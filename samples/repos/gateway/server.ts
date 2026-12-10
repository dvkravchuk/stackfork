import http from 'node:http';

type Call = 'off' | { url: string; status?: number; body?: unknown; error?: string };

const port = Number(process.env.PORT ?? 5410);
const ordersUrl = process.env.ORDERS_URL;

async function call(url: string | undefined): Promise<Call> {
  if (!url) return 'off';
  try {
    const response = await fetch(url);
    return { url, status: response.status, body: await response.json() };
  } catch (e) {
    return { url, error: (e as Error).message };
  }
}

http.createServer(async (request, response) => {
  if (request.url === '/health') return response.end('ok');
  const body = { service: 'gateway', language: 'TypeScript', orders: await call(ordersUrl) };
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(body));
}).listen(port, () => console.log(`gateway on http://localhost:${port}`));
