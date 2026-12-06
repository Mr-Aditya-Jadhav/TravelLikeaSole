export const config = {
  port: Number(process.env.PORT || 5173),
  host: process.env.HOST || '127.0.0.1',
  researchConfigured: !!(
    process.env.OPENAI_API_KEY &&
    process.env.OPENAI_MODEL_FAST &&
    process.env.OPENAI_MODEL_MAIN &&
    process.env.TAVILY_API_KEY
  ),
  production: process.env.NODE_ENV === 'production',
  agentTimeoutSeconds: 120,
  frontendOrigins: (process.env.FRONTEND_ORIGINS || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean),
  backendUrl: process.env.VERCEL_URL
    ? 'https://' + process.env.VERCEL_URL
    : process.env.BACKEND_URL || '',
};
