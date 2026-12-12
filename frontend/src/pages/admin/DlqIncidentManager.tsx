import React, { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import type { DlqMessageItem } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { ConfirmActionModal } from '../../components/monitoring/ConfirmActionModal';
import { useMonitoringRequest } from '../../components/monitoring/useMonitoringRequest';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { DetailDrawer } from '../../components/admin/DetailDrawer';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { TablePagination, useTablePagination } from '../../components/admin/TablePagination';

 type QueueKey = 'cv' | 'notification';
type DlqData = { queueKey: QueueKey; queueName: string; approximateCount: number; inFlightCount: number; visibilityTimeoutSec: number; messages: DlqMessageItem[]; history: Array<Record<string, unknown>>; historyWarning?: string };
type PendingAction = { kind: 'redrive' | 'delete' | 'redriveAll' | 'purge'; message?: DlqMessageItem };

const CATEGORY_LABELS: Record<string, string> = {
  OCR_ERROR: 'Lỗi OCR', BEDROCK_THROTTLE: 'Giới hạn Bedrock', TIMEOUT: 'Hết thời gian xử lý',
  INVALID_PAYLOAD: 'Payload không hợp lệ', NOTIFICATION_ERROR: 'Lỗi thông báo', UNKNOWN: 'Chưa phân loại'
};

export const DlqIncidentManager: React.FC = () => {
  const { hasPermission } = useAuth();
  const canBulk = hasPermission('ops:dlq_destructive');
  const [searchParams, setSearchParams] = useSearchParams();
  const [queue, setQueue] = useState<QueueKey>(searchParams.get('queue') === 'notification' ? 'notification' : 'cv');
  const [selected, setSelected] = useState<DlqMessageItem | null>(null);
  const [action, setAction] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const request = useCallback(async (): Promise<DlqData> => {
    const [messages, history] = await Promise.all([
      api.getAdminDlqMessages(queue),
      api.getMonitoringDlqHistory().catch(() => null)
    ]);
    return { ...messages, history: history?.history || [], historyWarning: history ? undefined : 'Không thể tải đầy đủ lịch sử xử lý DLQ.' };
  }, [queue]);
  const { data, loading, error, lastUpdated, refresh } = useMonitoringRequest(request);
  const messagesPagination = useTablePagination(data?.messages || [], 10, queue);

  const selectQueue = (next: QueueKey) => {
    setQueue(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'notification') params.set('queue', next); else params.delete('queue');
    setSearchParams(params, { replace: true });
    setSelected(null);
  };

  const runAction = async ({ reason }: { reason: string }) => {
    if (!action || !data) return;
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      if (action.kind === 'redrive' && action.message) {
        const response = await api.redriveDlq({ queue, reason, messageId: action.message.messageId, receiptHandle: action.message.receiptHandle, body: action.message.body });
        setNotice(response.message || 'Thông điệp đã được chuyển về hàng đợi chính.');
      } else if (action.kind === 'delete' && action.message) {
        await api.deleteDlqMessage({ queue, reason, messageId: action.message.messageId, receiptHandle: action.message.receiptHandle });
        setNotice(`Đã xóa thông điệp ${action.message.messageId}.`);
      } else if (action.kind === 'redriveAll') {
        const response = await api.redriveDlq({ queue, mode: 'ALL', reason });
        setNotice(response.message || 'Đã bắt đầu redrive hàng đợi.');
      } else if (action.kind === 'purge') {
        await api.deleteDlqMessage({ queue, purgeAll: true, reason, confirmQueueName: data.queueName });
        setNotice(`Đã yêu cầu xóa toàn bộ thông điệp trong ${data.queueName}.`);
      }
      setAction(null);
      setSelected(null);
      await refresh();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể hoàn tất thao tác DLQ.');
    } finally {
      setBusy(false);
    }
  };

  const copyPayload = async () => {
    if (!selected) return;
    try {
      const formatted = (() => { try { return JSON.stringify(JSON.parse(selected.body), null, 2); } catch { return selected.body; } })();
      await navigator.clipboard.writeText(formatted);
      setCopyNotice('Đã sao chép nội dung thông điệp.');
    } catch { setCopyNotice('Trình duyệt không cho phép sao chép nội dung.'); }
  };

  const confirmText = action?.kind === 'purge' ? data?.queueName : action?.kind === 'redriveAll' ? `REDRIVE ${data?.queueName}` : undefined;
  const actionTitle = action?.kind === 'purge' ? 'Xóa toàn bộ hàng đợi' : action?.kind === 'redriveAll' ? 'Redrive toàn bộ hàng đợi' : action?.kind === 'delete' ? 'Xóa thông điệp lỗi' : 'Redrive thông điệp lỗi';
  const actionDescription = action?.message ? `Thông điệp ${action.message.messageId} sẽ được xử lý trên hàng đợi ${data?.queueName}.` : `Thao tác sẽ ảnh hưởng đến hàng đợi ${data?.queueName} và được ghi vào Ops Audit.`;

  return (
    <div className="mon-page">
      <AdminPageHeader title="Quản lý hàng đợi lỗi" subtitle="Xem nguyên nhân, kiểm tra payload và khôi phục có kiểm soát các thông điệp DLQ." breadcrumbs={['Quản trị', 'Giám sát hệ thống', 'Hàng đợi lỗi (DLQ)']} />
      <div className="mon-toolbar mon-toolbar-static">
        <label className="mon-control-label"><span>Hàng đợi lỗi</span><select value={queue} onChange={(event) => selectQueue(event.target.value as QueueKey)}><option value="cv">CV Pipeline</option><option value="notification">Thông báo</option></select></label>
        <span className="mon-last-updated">{data?.queueName ? `${data.queueName} · ` : ''}{lastUpdated ? `Đọc ${new Date(lastUpdated).toLocaleTimeString('vi-VN')}` : 'Chưa đọc'}</span>
        <button type="button" className="mon-button" onClick={refresh} disabled={loading || busy}>{loading ? 'Đang đọc' : 'Làm mới danh sách'}</button>
      </div>
      {notice && <div className="mon-data-notice is-success" role="status">{notice}</div>}
      {actionError && <div className="mon-inline-error" role="alert">{actionError}</div>}
      {loading && <AdminSkeleton variant="dashboard" label="Đang tải dữ liệu hàng đợi lỗi" />}
      {!loading && error && <div className="mon-state mon-state-error" role="alert"><p>{error}</p><button className="mon-button" type="button" onClick={refresh}>Thử tải lại</button></div>}
      {!loading && !error && data && <>
        {data.historyWarning && <div className="mon-data-notice is-warning">{data.historyWarning}</div>}
        <section className="mon-kpi-strip mon-kpi-strip-3">
          <div><span>Thông điệp trong DLQ</span><strong className={data.approximateCount ? 'mon-value-bad' : ''}>{(data.approximateCount ?? 0).toLocaleString('vi-VN')}</strong><small>Số lượng ước tính từ SQS</small></div>
          <div><span>Đang được xử lý</span><strong>{(data.inFlightCount ?? 0).toLocaleString('vi-VN')}</strong><small>{typeof data.visibilityTimeoutSec === 'number' ? `Visibility timeout ${data.visibilityTimeoutSec} giây` : 'Đang ẩn khỏi hàng đợi chính'}</small></div>
          <div><span>Thông điệp đã tải</span><strong>{data.messages.length}</strong><small>Tối đa 10 thông điệp mỗi lần đọc</small></div>
        </section>
        <section className="mon-panel">
          <header className="mon-panel-header"><div><h2>Thông điệp cần phân loại</h2><p>Nội dung được hiển thị giới hạn cho tài khoản có quyền quản lý DLQ.</p></div>
            {canBulk && <div className="mon-row-actions"><button type="button" className="mon-button" onClick={() => setAction({ kind: 'redriveAll' })} disabled={!data.approximateCount || busy}>Redrive hàng loạt</button><button type="button" className="mon-button is-danger" onClick={() => setAction({ kind: 'purge' })} disabled={!data.approximateCount || busy}>Xóa sạch hàng đợi</button></div>}
          </header>
          {data.messages.length === 0 ? <div className="mon-empty">Không có thông điệp hiển thị trong DLQ. Số lượng xấp xỉ hiện tại là {data.approximateCount}.</div> : <div className="mon-table-wrap"><table className="mon-table"><thead><tr><th>Thông điệp</th><th>Nguyên nhân</th><th>Số lần nhận</th><th>Gửi lúc</th><th>Thao tác</th></tr></thead><tbody>
            {messagesPagination.paginatedItems.map((message) => <tr key={message.messageId}><td><strong className="mon-id">{message.messageId}</strong><small className="mon-cell-sub">{message.parsed?.errorSummary || message.body.slice(0, 120)}</small></td><td>{CATEGORY_LABELS[message.parsed?.errorCategory || 'UNKNOWN'] || 'Chưa phân loại'}</td><td className="mon-number-cell">{message.attributes?.ApproximateReceiveCount || '1'}</td><td>{message.parsed?.sentTimestamp ? new Date(message.parsed.sentTimestamp).toLocaleString('vi-VN') : '—'}</td><td><div className="mon-row-actions"><button type="button" className="mon-inline-button" onClick={() => setSelected(message)}>Chi tiết</button><button type="button" className="mon-inline-button" disabled={busy} onClick={() => setAction({ kind: 'redrive', message })}>Redrive</button><button type="button" className="mon-inline-button is-danger-text" disabled={busy} onClick={() => setAction({ kind: 'delete', message })}>Xóa</button></div></td></tr>)}
          </tbody></table></div>}
           <TablePagination totalItems={messagesPagination.totalItems} currentPage={messagesPagination.page} pageSize={messagesPagination.pageSize} onPageChange={messagesPagination.setPage} onPageSizeChange={messagesPagination.setPageSize} itemLabel="thông điệp" />
        </section>
        <section className="mon-panel">
          <header className="mon-panel-header"><div><h2>Lịch sử thao tác</h2><p>Ops Audit và trạng thái tác vụ di chuyển SQS gần nhất</p></div></header>
          {data.history.length === 0 ? <div className="mon-empty">Chưa có thao tác DLQ được ghi nhận.</div> : <div className="mon-history-list">{data.history.slice(0, 8).map((item, index) => <div key={String(item.auditId || index)}><strong>{String(item.action || 'Thao tác DLQ')}</strong><span>{String(item.actorEmail || item.actorId || 'Quản trị viên')} · {item.timestamp ? new Date(String(item.timestamp)).toLocaleString('vi-VN') : '—'}</span><small>{String(item.reason || '')}</small></div>)}</div>}
        </section>
      </>}

      <DetailDrawer open={Boolean(selected)} title="Chi tiết thông điệp" description={selected ? `${selected.messageId} · ${CATEGORY_LABELS[selected.parsed?.errorCategory || 'UNKNOWN']}` : undefined} onClose={() => { setSelected(null); setCopyNotice(null); }} width="wide">
        {selected && <>
          <dl className="mon-detail-list"><div><dt>Tóm tắt lỗi</dt><dd>{selected.parsed?.errorSummary || 'Không có mô tả lỗi'}</dd></div><div><dt>Application ID</dt><dd>{selected.parsed?.applicationId || '—'}</dd></div><div><dt>Document ID</dt><dd>{selected.parsed?.documentId || '—'}</dd></div><div><dt>S3 key</dt><dd>{selected.parsed?.s3Key || '—'}</dd></div><div><dt>Số lần nhận</dt><dd>{selected.attributes?.ApproximateReceiveCount || '1'}</dd></div></dl>
          <div className="mon-drawer-json-header"><h3>Nội dung thông điệp</h3><button type="button" className="mon-button" onClick={() => void copyPayload()}>Sao chép JSON</button></div>
          {copyNotice && <p className="mon-filter-note" role="status">{copyNotice}</p>}
          <pre className="mon-json">{(() => { try { return JSON.stringify(JSON.parse(selected.body), null, 2); } catch { return selected.body; } })()}</pre>
        </>}
      </DetailDrawer>
      <ConfirmActionModal open={Boolean(action)} title={actionTitle} description={actionDescription} confirmLabel={action?.kind === 'delete' || action?.kind === 'purge' ? 'Xác nhận xóa' : 'Xác nhận redrive'} requiredText={confirmText} destructive={action?.kind === 'delete' || action?.kind === 'purge'} busy={busy} onCancel={() => setAction(null)} onConfirm={runAction} />
    </div>
  );
};
