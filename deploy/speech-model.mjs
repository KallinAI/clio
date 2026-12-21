// Makes sure the speech model is downloaded. Run inside the app container by scripts/deploy.sh:
//   docker compose exec -T app node --input-type=module - < speech-model.mjs
// Safe to run again: it does nothing when the model is already there.
const service = "http://whisper:8000";
const model = process.env.TRANSCRIBE_MODEL ?? "Systran/faster-whisper-large-v3";

async function ready() {
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      if ((await fetch(`${service}/health`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error("The speech service did not start within three minutes. See: docker compose logs whisper");
}

await ready();
const installed = await (await fetch(`${service}/v1/models`)).json();
if (installed.data.some((entry) => entry.id === model)) {
  console.log(`speech model ready: ${model}`);
} else {
  console.log(`downloading speech model ${model} (about 3 GB, first time only)`);
  const answer = await fetch(`${service}/v1/models/${model}`, { method: "POST" });
  const text = (await answer.text()).slice(0, 300);
  if (!answer.ok) {
    console.error(`could not download the speech model (${answer.status}): ${text}`);
    process.exit(1);
  }
  console.log(`speech model ready: ${model}`);
}
