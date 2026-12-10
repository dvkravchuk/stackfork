import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

function App() {
  const [gateway, setGateway] = useState('loading...');
  useEffect(() => {
    fetch('/api/')
      .then((r) => r.json())
      .then((body) => setGateway(JSON.stringify(body, null, 2)))
      .catch((e) => setGateway(e.message));
  }, []);
  return (
    <main>
      <h1>shop-web (React)</h1>
      <pre>{gateway}</pre>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
