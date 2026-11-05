import type { ReactionContent } from "@/bindings/ReactionContent";

export const REACTIONS: { content: ReactionContent; emoji: string; label: string }[] = [
  { content: "THUMBS_UP", emoji: "👍", label: "Thumbs up" },
  { content: "THUMBS_DOWN", emoji: "👎", label: "Thumbs down" },
  { content: "LAUGH", emoji: "😄", label: "Laugh" },
  { content: "HOORAY", emoji: "🎉", label: "Hooray" },
  { content: "CONFUSED", emoji: "😕", label: "Confused" },
  { content: "HEART", emoji: "❤️", label: "Heart" },
  { content: "ROCKET", emoji: "🚀", label: "Rocket" },
  { content: "EYES", emoji: "👀", label: "Eyes" },
];

export const reactionEmoji = (content: ReactionContent) =>
  REACTIONS.find((r) => r.content === content)?.emoji ?? "";

const RAW = `+1 👍|-1 👎|smile 😄|laughing 😆|joy 😂|rofl 🤣|wink 😉|blush 😊|grin 😁|sweat_smile 😅|thinking 🤔|neutral_face 😐|confused 😕|cry 😢|sob 😭|angry 😠|rage 😡|scream 😱|sunglasses 😎|nerd_face 🤓|monocle_face 🧐|exploding_head 🤯|partying_face 🥳|innocent 😇|upside_down_face 🙃|relieved 😌|sleeping 😴|zipper_mouth_face 🤐|shushing_face 🤫|face_with_rolling_eyes 🙄|grimacing 😬|hugs 🤗|eyes 👀|eye 👁️|heart ❤️|orange_heart 🧡|yellow_heart 💛|green_heart 💚|blue_heart 💙|purple_heart 💜|black_heart 🖤|broken_heart 💔|sparkling_heart 💖|fire 🔥|sparkles ✨|star ⭐|star2 🌟|zap ⚡|boom 💥|tada 🎉|confetti_ball 🎊|rocket 🚀|bug 🐛|beetle 🪲|ant 🐜|lady_beetle 🐞|hammer 🔨|wrench 🔧|hammer_and_wrench 🛠️|gear ⚙️|nut_and_bolt 🔩|toolbox 🧰|construction 🚧|warning ⚠️|no_entry ⛔|stop_sign 🛑|x ❌|heavy_check_mark ✔️|white_check_mark ✅|ballot_box_with_check ☑️|question ❓|exclamation ❗|bulb 💡|memo 📝|pencil2 ✏️|book 📖|books 📚|bookmark 🔖|label 🏷️|package 📦|truck 🚚|lock 🔒|unlock 🔓|key 🔑|shield 🛡️|link 🔗|paperclip 📎|pushpin 📌|mag 🔍|chart_with_upwards_trend 📈|chart_with_downwards_trend 📉|bar_chart 📊|calendar 📅|clock3 🕒|hourglass ⏳|alarm_clock ⏰|bell 🔔|no_bell 🔕|speech_balloon 💬|thought_balloon 💭|mega 📣|loudspeaker 📢|inbox_tray 📥|outbox_tray 📤|email 📧|computer 💻|keyboard ⌨️|desktop_computer 🖥️|iphone 📱|floppy_disk 💾|cd 💿|globe_with_meridians 🌐|art 🎨|lipstick 💄|recycle ♻️|wastebasket 🗑️|broom 🧹|soap 🧼|test_tube 🧪|microscope 🔬|dna 🧬|robot 🤖|alien 👽|ghost 👻|skull 💀|poop 💩|clown_face 🤡|see_no_evil 🙈|hear_no_evil 🙉|speak_no_evil 🙊|wave 👋|raised_hands 🙌|clap 👏|pray 🙏|handshake 🤝|muscle 💪|point_up ☝️|point_right 👉|ok_hand 👌|v ✌️|crossed_fingers 🤞|metal 🤘|call_me_hand 🤙|thumbsup 👍|thumbsdown 👎|100 💯|heavy_plus_sign ➕|heavy_minus_sign ➖|arrow_up ⬆️|arrow_down ⬇️|arrow_right ➡️|arrow_left ⬅️|rewind ⏪|fast_forward ⏩|repeat 🔁|twisted_rightwards_arrows 🔀|coffee ☕|beer 🍺|pizza 🍕|cake 🍰|cookie 🍪|tea 🍵|apple 🍎|lemon 🍋|seedling 🌱|evergreen_tree 🌲|cactus 🌵|sunny ☀️|cloud ☁️|umbrella ☔|snowflake ❄️|rainbow 🌈|ocean 🌊|earth_americas 🌎|crescent_moon 🌙|trophy 🏆|medal_sports 🏅|crown 👑|gem 💎|moneybag 💰|gift 🎁|balloon 🎈|dart 🎯|game_die 🎲|jigsaw 🧩|crystal_ball 🔮|magic_wand 🪄|zzz 💤|sweat_drops 💦|dash 💨|hole 🕳️|rotating_light 🚨|triangular_flag_on_post 🚩|checkered_flag 🏁|white_flag 🏳️|pirate_flag 🏴‍☠️|cat 🐱|dog 🐶|fox_face 🦊|unicorn 🦄|bee 🐝|turtle 🐢|snail 🐌|octopus 🐙|whale 🐳|penguin 🐧|owl 🦉|crab 🦀|snake 🐍|dragon 🐉|sauropod 🦕|t-rex 🦖`;

export const EMOJI: { code: string; emoji: string }[] = RAW.split("|").map((pair) => {
  const space = pair.indexOf(" ");
  return { code: pair.slice(0, space), emoji: pair.slice(space + 1) };
});

export function searchEmoji(query: string, limit = 8): { code: string; emoji: string }[] {
  const q = query.toLowerCase();
  if (!q) return EMOJI.slice(0, limit);
  const starts = EMOJI.filter((e) => e.code.startsWith(q));
  const contains = EMOJI.filter((e) => !e.code.startsWith(q) && e.code.includes(q));
  return [...starts, ...contains].slice(0, limit);
}
