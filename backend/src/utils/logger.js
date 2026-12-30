const formatDetails = (details) => {
  if (details === undefined || details === null) return '';
  if (typeof details === 'string') return details;
  try {
    return JSON.stringify(details);
  } catch {
    return String(details);
  }
};

export const logTraffic = (direction, channel, event, details) => {
  const ts = new Date().toISOString();
  const suffix = details !== undefined ? ` ${formatDetails(details)}` : '';
  console.log(`[${ts}] [${direction}] [${channel}] ${event}${suffix}`);
};

export const httpTrafficLogger = (req, res, next) => {
  const start = Date.now();
  const path = req.originalUrl || req.url;

  logTraffic('IN', 'HTTP', `${req.method} ${path}`);

  res.on('finish', () => {
    logTraffic('OUT', 'HTTP', `${req.method} ${path}`, {
      statusCode: res.statusCode,
      durationMs: Date.now() - start
    });
  });

  next();
};
