let activeAudio = null;
let speakToken = 0;

function stripForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' الكود مكتوب على الشاشة. ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*#_`|>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function chunkText(text, maxLen = 170) {
  const re = new RegExp(`[^.!؟\\n]{1,${maxLen}}[.!؟\\n]?`, 'g');
  return text.match(re) || [text];
}

export function stopAllAudio() {
  speakToken += 1;
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
  if (activeAudio) {
    activeAudio.pause();
    if (activeAudio.dataset.blobUrl) {
      URL.revokeObjectURL(activeAudio.dataset.blobUrl);
    }
    activeAudio = null;
  }
}

export async function speak(text, engine = 'browser') {
  stopAllAudio();
  const clean = stripForSpeech(text);
  if (!clean) return;

  const myToken = speakToken;

  if (engine === 'edge') {
    try {
      for (const chunk of chunkText(clean, 150)) {
        if (myToken !== speakToken) return;
        const url = `https://api.streamelements.com/kappa/v2/speech?voice=ar-EG-AmiraNeural&text=${encodeURIComponent(chunk)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error('TTS unavailable');
        const blobUrl = URL.createObjectURL(await res.blob());
        if (myToken !== speakToken) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        const audio = new Audio(blobUrl);
        audio.dataset.blobUrl = blobUrl;
        activeAudio = audio;
        await new Promise((resolve) => {
          audio.onended = resolve;
          audio.onerror = resolve;
          audio.play().catch(resolve);
        });
        URL.revokeObjectURL(blobUrl);
        if (activeAudio === audio) activeAudio = null;
      }
      return;
    } catch {
      if (myToken !== speakToken) return;
      // Fallback to browser synthesis
    }
  }

  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  if (!synth) return;

  const voices = synth.getVoices();
  const arabicVoice = voices.find((v) => v.lang && v.lang.startsWith('ar'));
  for (const part of chunkText(clean, 180)) {
    const utter = new SpeechSynthesisUtterance(part);
    utter.lang = 'ar-SA';
    if (arabicVoice) utter.voice = arabicVoice;
    synth.speak(utter);
  }
}

export function createSpeechRecognizer({ onResult, onStateChange }) {
  const SR = typeof window !== 'undefined'
    ? (window.SpeechRecognition || window.webkitSpeechRecognition)
    : null;
  if (!SR) return null;

  const rec = new SR();
  rec.lang = 'ar-SA';
  rec.interimResults = false;
  let active = false;

  rec.onstart = () => {
    active = true;
    onStateChange(true);
  };
  rec.onend = () => {
    active = false;
    onStateChange(false);
  };
  rec.onerror = () => {
    active = false;
    onStateChange(false);
  };
  rec.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript || '';
    if (transcript.trim()) onResult(transcript.trim());
  };

  return {
    toggle() {
      if (active) {
        rec.stop();
      } else {
        stopAllAudio();
        try {
          rec.start();
        } catch {
          rec.stop();
        }
      }
    },
    stop() {
      if (active) rec.stop();
    },
  };
}
