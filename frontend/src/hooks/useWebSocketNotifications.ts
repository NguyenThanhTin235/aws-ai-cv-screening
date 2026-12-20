import { useEffect, useRef, useState } from 'react';
import type { WsApplicationStatusEvent } from '../types';

const WS_URL = import.meta.env.VITE_WS_URL || '';

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'disabled';

interface UseWebSocketOptions {
  token: string | null;
  onEvent: (event: WsApplicationStatusEvent) => void;
}

/**
 * Pure WebSocket notification hook with exponential backoff and mock-token guard.
 */
export function useWebSocketNotifications({ token, onEvent }: UseWebSocketOptions): WsConnectionStatus {
  const [status, setStatus] = useState<WsConnectionStatus>(() =>
    !WS_URL || !token || token.startsWith('mock-jwt-token-') ? 'disabled' : 'disconnected'
  );

  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const tokenRef = useRef(token);
  tokenRef.current = token;

  useEffect(() => {
    const currentToken = tokenRef.current;
    if (!WS_URL || !currentToken || currentToken.startsWith('mock-jwt-token-')) {
      setStatus('disabled');
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;
    let stopped = false;

    const connect = () => {
      if (stopped) return;
      const latestToken = tokenRef.current;
      if (!latestToken || latestToken.startsWith('mock-jwt-token-')) {
        setStatus('disabled');
        return;
      }

      setStatus('connecting');
      const openedAt = Date.now();
      const separator = WS_URL.includes('?') ? '&' : '?';
      ws = new WebSocket(`${WS_URL}${separator}token=${encodeURIComponent(latestToken)}`);

      ws.onopen = () => {
        attempt = 0;
        setStatus('connected');
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as WsApplicationStatusEvent;
          if (
            parsed &&
            (parsed.type === 'APPLICATION_AI_STATUS' ||
              parsed.type === 'NOTIFICATION_CREATED' ||
              parsed.type === 'CV_AI_TASK_STATUS')
          ) {
            onEventRef.current(parsed);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = (ev) => {
        if (stopped) return;
        setStatus('disconnected');

        // Stop retrying if handshake failed immediately (e.g. 401 expired Cognito token)
        const livedMs = Date.now() - openedAt;
        if (livedMs < 1500 && ev.code !== 1000 && attempt >= 2) {
          return;
        }

        const delayMs = Math.min(30000, 1000 * Math.pow(2, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      stopped = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      ws?.close(1000, 'unmount');
    };
  }, [token]);

  return status;
}
