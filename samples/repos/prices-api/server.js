const http = require('node:http');

const port = Number(process.env.PORT ?? 5413);
const quotesUrl = process.env.QUOTES_URL;

async function call(url) {
  if (!url) return 'off';
  try {
    const response = await fetch(url);
    return { url, status: response.status, body: (await response.text()).slice(0, 200) };
  } catch (e) {
    return { url, error: e.message };
  }
}

http.createServer(async (request, response) => {
  if (request.url === '/health') return response.end('ok');
  const body = { service: 'prices-api', language: 'JavaScript', price: 42, quotes: await call(quotesUrl) };
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(body));
}).listen(port, () => console.log(`prices-api on http://localhost:${port}`));
