// TEST-ONLY preload (node --import): serves a test JWKS in place of https://appleid.apple.com/auth/keys
// so Sign in with Apple can be exercised end-to-end without Apple's network. Never used in production.
const jwks = process.env.FATTESHHA_TEST_APPLE_JWKS;
if (jwks) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.href || input?.url || '';
    if (String(url).startsWith('https://appleid.apple.com/auth/keys')) {
      return new Response(jwks, { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(input, init);
  };
}
