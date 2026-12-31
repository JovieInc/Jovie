export function healthyAdmissionResources() {
  const bucket = {
    remaining: 500,
    reset: Math.floor(Date.now() / 1000) + 3600,
  };
  return JSON.stringify({ core: bucket, graphql: bucket });
}
