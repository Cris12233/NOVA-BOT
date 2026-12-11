const trivia = [
  { q: "¿Qué planeta es conocido como el planeta rojo?", a: ["Marte", "Venus", "Júpiter"], correct: 0 },
  { q: "¿Cuántas notas musicales hay en la escala básica?", a: ["5", "7", "8"], correct: 1 },
  { q: "¿Qué animal es el mamífero más grande?", a: ["Elefante africano", "Ballena azul", "Jirafa"], correct: 1 },
  { q: "¿Cuál es el océano más grande?", a: ["Atlántico", "Índico", "Pacífico"], correct: 2 },
  { q: "¿Cuántos lados tiene un hexágono?", a: ["5", "6", "8"], correct: 1 }
];

const riddles = [
  { q: "Tengo agujas y no sé coser; tengo números y no sé leer. ¿Qué soy?", a: "El reloj." },
  { q: "Cuanto más me quitas, más grande me hago. ¿Qué soy?", a: "Un agujero." },
  { q: "Tiene dientes y no come. ¿Qué es?", a: "El peine." },
  { q: "Vuelo sin alas y lloro sin ojos. ¿Qué soy?", a: "La nube." }
];

const jokes = [
  "¿Qué hace una abeja en el gimnasio? ¡Zum-ba! 🐝",
  "¿Qué le dijo un semáforo a otro? No me mires, me estoy cambiando. 🚦",
  "¿Qué hace una computadora cuando tiene frío? Cierra Windows. 💻",
  "¿Cuál es el colmo de un músico? Perder el compás. 🎵"
];

const sessions = new Map();
const scores = new Map();

export function getScore(user) {
  return scores.get(user) ?? 0;
}

export function addPoints(user, points) {
  scores.set(user, getScore(user) + points);
  return getScore(user);
}

export function leaderboard() {
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
}

export function startTrivia(user) {
  const item = trivia[Math.floor(Math.random() * trivia.length)];
  sessions.set(user, { type: "trivia", item });
  return `🧠 *TRIVIA NOVA*\n\n${item.q}\n\n1️⃣ ${item.a[0]}\n2️⃣ ${item.a[1]}\n3️⃣ ${item.a[2]}\n\nResponde con 1, 2 o 3.`;
}

export function startRiddle(user) {
  const item = riddles[Math.floor(Math.random() * riddles.length)];
  sessions.set(user, { type: "riddle", item });
  return `🧩 *ACERTIJO NOVA*\n\n${item.q}\n\nResponde con tu solución. Escribe *pista* si necesitas ayuda.`;
}

export function answerGame(user, answer) {
  const session = sessions.get(user);
  if (!session) return null;

  if (session.type === "trivia") {
    const choice = Number(answer.trim()) - 1;
    if (![0, 1, 2].includes(choice)) return "Responde con 1, 2 o 3.";
    sessions.delete(user);
    if (choice === session.item.correct) {
      const total = addPoints(user, 10);
      return `🎉 ¡Correcto! Ganaste 10 puntos.\n⭐ Total: ${total} puntos.`;
    }
    return `Casi 😅 La respuesta era: *${session.item.a[session.item.correct]}*.`;
  }

  if (session.type === "riddle") {
    if (answer.trim().toLowerCase() === "pista") return "💡 Pista: piensa en algo que puedes encontrar en casa.";
    sessions.delete(user);
    const normalized = answer.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const expected = session.item.a.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[.!]/g, "");
    if (normalized.includes(expected.replace(/[.!]/g, "")) || expected.includes(normalized)) {
      const total = addPoints(user, 10);
      return `¡Lo acertaste! 🏆 +10 puntos. Total: ${total}.`;
    }
    return `¡Buen intento! La respuesta era: *${session.item.a}*`;
  }
  return null;
}

export function randomJoke() {
  return jokes[Math.floor(Math.random() * jokes.length)];
}
