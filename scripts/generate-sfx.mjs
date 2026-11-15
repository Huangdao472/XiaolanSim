import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const sampleRate = 22050;
const outputDir = resolve(process.cwd(), ".audio-source/sfx");
await mkdir(outputDir, { recursive: true });

function envelope(time, duration, attack = 0.012, release = 0.08) {
  const fadeIn = Math.min(1, time / Math.max(0.001, attack));
  const fadeOut = Math.min(1, (duration - time) / Math.max(0.001, release));
  return Math.max(0, Math.min(fadeIn, fadeOut));
}

function sequence(notes, duration, noiseAmount = 0) {
  return Array.from({ length: Math.floor(duration * sampleRate) }, (_, index) => {
    const time = index / sampleRate;
    let value = 0;
    for (const note of notes) {
      if (time < note.start || time > note.start + note.duration) continue;
      const local = time - note.start;
      const phase = Math.PI * 2 * (
        note.frequency * local +
        (note.glide ?? 0) * local * local * 0.5
      );
      const harmonic = Math.sin(phase) + (note.harmonic ?? 0) * Math.sin(phase * 2);
      value += harmonic * (note.gain ?? 0.2) *
        envelope(local, note.duration, note.attack ?? 0.01, note.release ?? 0.12);
    }
    if (noiseAmount > 0) {
      const decay = Math.exp(-time * 5.5);
      value += (Math.random() * 2 - 1) * noiseAmount * decay;
    }
    return value;
  });
}

function writeWav(name, samples) {
  const peak = Math.max(0.001, ...samples.map((sample) => Math.abs(sample)));
  const gain = Math.min(1, 0.92 / peak);
  const dataLength = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataLength);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataLength, 40);
  samples.forEach((sample, index) => {
    const value = Math.max(-1, Math.min(1, sample * gain));
    buffer.writeInt16LE(Math.round(value * 32767), 44 + index * 2);
  });
  return writeFile(resolve(outputDir, `${name}.wav`), buffer);
}

const sounds = {
  click: sequence([
    { start: 0, duration: 0.075, frequency: 1180, glide: -2200, gain: 0.18 },
  ], 0.08, 0.025),
  select: sequence([
    { start: 0, duration: 0.11, frequency: 620, glide: 100, gain: 0.18 },
    { start: 0.07, duration: 0.14, frequency: 880, glide: 80, gain: 0.16, harmonic: 0.2 },
  ], 0.23),
  station: sequence([
    { start: 0, duration: 0.14, frequency: 520, glide: 180, gain: 0.18 },
    { start: 0.06, duration: 0.15, frequency: 760, gain: 0.14, harmonic: 0.35 },
  ], 0.24),
  dispatch: sequence([
    { start: 0, duration: 0.48, frequency: 95, glide: 90, gain: 0.22, harmonic: 0.15, release: 0.2 },
    { start: 0.08, duration: 0.34, frequency: 180, glide: 90, gain: 0.1, harmonic: 0.2 },
  ], 0.5, 0.055),
  arrive: sequence([
    { start: 0, duration: 0.2, frequency: 523.25, gain: 0.16, harmonic: 0.2 },
    { start: 0.12, duration: 0.28, frequency: 783.99, gain: 0.16, harmonic: 0.25 },
  ], 0.42),
  notification: sequence([
    { start: 0, duration: 0.16, frequency: 659.25, gain: 0.14 },
    { start: 0.12, duration: 0.18, frequency: 880, gain: 0.14 },
    { start: 0.27, duration: 0.22, frequency: 1046.5, gain: 0.12 },
  ], 0.52),
  task: sequence([
    { start: 0, duration: 0.2, frequency: 523.25, gain: 0.13 },
    { start: 0.13, duration: 0.2, frequency: 659.25, gain: 0.14 },
    { start: 0.26, duration: 0.3, frequency: 783.99, gain: 0.16, harmonic: 0.2 },
  ], 0.58),
  warning: sequence([
    { start: 0, duration: 0.16, frequency: 300, gain: 0.16 },
    { start: 0.19, duration: 0.19, frequency: 235, gain: 0.17 },
  ], 0.4),
  error: sequence([
    { start: 0, duration: 0.14, frequency: 420, glide: -180, gain: 0.15 },
    { start: 0.13, duration: 0.2, frequency: 250, glide: -100, gain: 0.16 },
  ], 0.36),
  complete: sequence([
    { start: 0, duration: 0.24, frequency: 523.25, gain: 0.13 },
    { start: 0.15, duration: 0.25, frequency: 659.25, gain: 0.13 },
    { start: 0.3, duration: 0.28, frequency: 783.99, gain: 0.14 },
    { start: 0.48, duration: 0.52, frequency: 1046.5, gain: 0.18, harmonic: 0.22 },
  ], 1.02),
};

await Promise.all(Object.entries(sounds).map(([name, samples]) => writeWav(name, samples)));
console.log(`Generated ${Object.keys(sounds).length} sound effects in ${outputDir}`);
