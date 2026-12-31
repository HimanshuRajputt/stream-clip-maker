// The one entry point: node clip.mjs <command> [arguments].
// Plain JavaScript, so that an old Node can still say what is wrong.

const COMMANDS = {
  doctor: "check that everything needed is installed",
  setup: "list the speech models, and download them with --download",
  get: "add a stream from your own recording or your own YouTube link",
  listen: "write down the loudness and the spoken words of a stream",
  sheets: "make pictures of the whole stream, to find moments",
  ruler: "find the face camera box and save it",
  peek: "look closely at a few seconds of a stream",
  make: "render clips from their edit files",
  look: "look at the frames of a finished clip",
  demo: "make a test video and render a clip from it",
};

function usage() {
  const lines = Object.entries(COMMANDS).map(([name, text]) => `  ${name.padEnd(8)}${text}`);
  return ["Usage: node clip.mjs <command> [arguments]", "", "Commands:", ...lines].join("\n");
}

async function main() {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 24) throw new Error(`This needs Node 24 or newer. You have ${process.versions.node}.`);

  const [name, ...args] = process.argv.slice(2);
  if (name === undefined || name === "help" || name === "--help") {
    console.log(usage());
    return;
  }
  // Only a name from the list is ever turned into a file name.
  if (!Object.hasOwn(COMMANDS, name)) throw new Error(`Unknown command "${name}".\n\n${usage()}`);
  const command = await import(new URL(`./commands/${name}.ts`, import.meta.url).href);
  await command.main(args);
}

main().catch((error) => {
  const debug = process.env.CLIPMAKER_DEBUG === "1";
  console.error(debug && error?.stack ? error.stack : (error?.message ?? String(error)));
  process.exitCode = 1;
});
