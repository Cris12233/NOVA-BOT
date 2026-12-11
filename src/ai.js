const conversations = new Map();

export async function askAI(user, message) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;

  const history = conversations.get(user) ?? [];
  const input = [
    {
      role: "system",
      content: "Eres NOVA BOT, un asistente de WhatsApp en español, amigable, divertido y respetuoso. Puedes conversar, proponer juegos, contar historias y ayudar con NOVA MUSIC. No inventes canciones ni afirmes haber enviado archivos si no se enviaron. Mantén respuestas breves y aptas para todo público."
    },
    ...history,
    { role: "user", content: message.slice(0, 3000) }
  ];

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      input,
      store: false,
      max_output_tokens: 350
    }),
    signal: AbortSignal.timeout(30000)
  });

  if (!response.ok) throw new Error(`El servicio de IA respondió ${response.status}.`);
  const data = await response.json();
  const answer = data.output
    ?.flatMap(item => item.content || [])
    .filter(item => item.type === "output_text")
    .map(item => item.text)
    .join("\n")
    .trim();

  if (!answer) return "No pude generar una respuesta esta vez. Intenta de nuevo.";
  const updated = [...history, { role: "user", content: message.slice(0, 1000) }, { role: "assistant", content: answer }].slice(-8);
  conversations.set(user, updated);
  return answer.slice(0, 3500);
}
