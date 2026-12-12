import http from 'k6/http';
import { check, fail } from 'k6';

export const options = {
  scenarios: {
    concurrent_upload_url_requests: {
      executor: 'per-vu-iterations',
      vus: 50,
      iterations: 1,
      maxDuration: '2m'
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<5000']
  }
};

export default function () {
  const baseUrl = __ENV.API_BASE_URL;
  const token = __ENV.CANDIDATE_TOKEN;
  const jobId = __ENV.JOB_ID;
  if (!baseUrl || !token || !jobId) {
    fail('Set API_BASE_URL, CANDIDATE_TOKEN, and JOB_ID before running the live k6 test.');
  }

  const response = http.post(
    `${baseUrl.replace(/\/$/, '')}/api/v1/applications/upload-url`,
    JSON.stringify({
      jobId,
      fileName: `load-candidate-${__VU}.pdf`,
      fileType: 'PDF',
      fileSize: 1024
    }),
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      tags: { endpoint: 'application-upload-url' }
    }
  );

  const passed = check(response, {
    'upload-url responds HTTP 200': (res) => res.status === 200,
    'upload-url returns a presigned URL': (res) => {
      try {
        const body = res.json();
        return Boolean(body?.data?.uploadUrl && body?.data?.s3Key?.startsWith('quarantine/'));
      } catch {
        return false;
      }
    }
  });
  if (!passed) {
    fail(`Upload URL request failed for VU ${__VU}: HTTP ${response.status}`);
  }
}
