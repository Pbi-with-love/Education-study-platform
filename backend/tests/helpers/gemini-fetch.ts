type Content = { parts: { text: string }[]; role: string };
export const requests: { systemInstruction: Content; contents: Content[] }[] = [];
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === '127.0.0.1') return original(input, init);
  if (
    url.origin !== 'https://generativelanguage.googleapis.com' ||
    url.pathname !== '/v1beta/models/gemini-2.5-flash:generateContent' ||
    init?.method !== 'POST'
  )
    throw Error('Unexpected request ' + url);
  requests.push(JSON.parse(String(init.body)));
  return Response.json({
    candidates: [
      { index: 0, content: { role: 'model', parts: [{ text: ' canned ' }] }, finishReason: 'STOP' },
    ],
  });
};
