export default {
  '/api': {
    target: process.env.GATEWAY_URL ?? 'http://localhost:5410',
    pathRewrite: { '^/api': '' },
  },
};
