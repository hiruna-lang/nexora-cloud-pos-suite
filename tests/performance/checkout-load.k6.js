// k6 Load & Performance Verification Script — Nexora Cloud POS Suite
// Validates Section 16 engineering SLAs against a dedicated staging/load-test server
// (NEVER run against a paying client's live production server).
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 10 }, // 10 concurrent cashiers ramp-up
    { duration: '2m', target: 25 },  // 25 concurrent cashiers sustained
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    'http_req_duration{endpoint:search}': ['p(95)<300'],
    'http_req_duration{endpoint:health}': ['p(95)<150'],
    http_req_failed: ['rate<0.01'],
  },
};

const BASE_URL = __ENV.API_BASE_URL || 'http://localhost:4000/api/v1';

export default function () {
  const healthRes = http.get(`${BASE_URL}/health`, {
    tags: { endpoint: 'health' },
  });
  check(healthRes, { 'health 200': (r) => r.status === 200 });

  const catalogRes = http.get(`${BASE_URL}/public/demo-portal/catalog`, {
    tags: { endpoint: 'search' },
  });
  check(catalogRes, {
    'catalog 200': (r) => r.status === 200,
    'has 15 products': (r) => r.json('products.length') === 15,
  });

  sleep(0.5);
}
