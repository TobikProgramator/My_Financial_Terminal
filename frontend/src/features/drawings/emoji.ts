/** Markers offered by the picker, grouped by what they usually flag on a chart. Names drive search. */
export const EMOJI_GROUPS: { id: string; label: string; items: { e: string; name: string }[] }[] = [
  {
    id: "flags", label: "Flags and pins", items: [
      { e: "🚩", name: "red flag important event" },
      { e: "🏁", name: "chequered flag finish end" },
      { e: "📍", name: "pin location point" },
      { e: "📌", name: "pushpin pin note" },
      { e: "⭐", name: "star highlight favourite" },
      { e: "🎯", name: "target price level goal" },
      { e: "🔔", name: "bell alert reminder" },
      { e: "🏷️", name: "label tag price" },
    ],
  },
  {
    id: "attention", label: "Attention", items: [
      { e: "⚠️", name: "warning risk caution" },
      { e: "❗", name: "exclamation important" },
      { e: "❓", name: "question unclear investigate" },
      { e: "🔍", name: "magnifying glass investigate look closer" },
      { e: "👀", name: "eyes watch" },
      { e: "💡", name: "idea light bulb" },
      { e: "✅", name: "check done confirmed" },
      { e: "❌", name: "cross wrong invalidated" },
    ],
  },
  {
    id: "events", label: "Events", items: [
      { e: "📅", name: "calendar scheduled date event" },
      { e: "🗓️", name: "spiral calendar schedule" },
      { e: "📰", name: "newspaper news headline" },
      { e: "🏛️", name: "central bank government policy" },
      { e: "🎤", name: "microphone speech earnings call" },
      { e: "📊", name: "bar chart data release earnings" },
      { e: "⏰", name: "alarm clock deadline" },
      { e: "🌍", name: "globe world macro" },
    ],
  },
  {
    id: "market", label: "Market", items: [
      { e: "📈", name: "chart increasing up trend" },
      { e: "📉", name: "chart decreasing down trend" },
      { e: "🐂", name: "bull bullish" },
      { e: "🐻", name: "bear bearish" },
      { e: "💰", name: "money bag" },
      { e: "💵", name: "dollar banknote cash" },
      { e: "🏦", name: "bank" },
      { e: "🛢️", name: "oil barrel energy" },
      { e: "🥇", name: "gold medal" },
      { e: "🏠", name: "house real estate" },
      { e: "🔥", name: "fire hot" },
      { e: "🧊", name: "ice cold freeze" },
    ],
  },
];

export const ALL_EMOJI = EMOJI_GROUPS.flatMap((g) => g.items);
