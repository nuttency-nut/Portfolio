import { createServer } from 'node:http';
import { serveDebt } from './server.mjs';
const port = Number(process.env.DEBT_PORT || 4187);
createServer((req, res) => serveDebt(req, res)).listen(port, '127.0.0.1', () => console.log(`Debt app: http://localhost:${port}/`));
