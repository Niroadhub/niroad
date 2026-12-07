import { handleHttp } from '../../../mcp/src/http.js';

export default (req) => handleHttp(req);

export const config = {
  path: '/mcp',
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ['ip', 'domain'] },
};
