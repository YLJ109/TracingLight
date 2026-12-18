export async function readAssistantStream(body: ReadableStream<Uint8Array>, append: (text:string) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let sessionId: number | null = null;
  let error: string | null = null;
  let gotDelta = false;
  let complete = false;
  function accept(frame: string) {
    const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart()).join('\n');
    if (!data) return;
    const event = JSON.parse(data);
    if (Number.isSafeInteger(event.session_id)) sessionId = event.session_id;
    if (typeof event.delta === 'string' && event.delta) {
      gotDelta = true;
      append(event.delta);
    }
    if (typeof event.error === 'string') error = event.error;
    if (event.done === true) complete = true;
  }
  try {
    while (!complete && !error) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, {stream: !done});
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? '';
      for (const frame of frames) accept(frame);
      if (done) { accept(buffer); break; }
    }
  } catch {
    error = '回复传输中断';
  } finally {
    reader.releaseLock();
  }
  if (!error && (!complete || !gotDelta)) error = '未收到完整回复，请重试';
  return { sessionId, error, gotDelta };
}
