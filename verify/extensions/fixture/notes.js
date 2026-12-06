const log = document.getElementById("log");

function line(key, text) {
  const item = document.createElement("li");
  item.dataset.line = key;
  item.textContent = `${key} ${text}`;
  log.append(item);
}

async function outcome(key, run) {
  try {
    const value = await run();
    line(key, `ok ${JSON.stringify(value ?? null)}`);
  } catch (error) {
    line(key, `refused ${error.code ?? "none"}`);
  }
}

function showContext(context) {
  document.getElementById("project").textContent = context.project?.name ?? "none";
}

function showTheme() {
  const styles = getComputedStyle(document.documentElement);
  document.getElementById("theme").textContent =
    `${satellite.theme().type} ${styles.getPropertyValue("--bg").trim()}`;
}

async function start() {
  const context = await satellite.context();
  showContext(context);
  showTheme();
  line("context", context.project === null ? "none" : `project ${context.project.name}`);
  line("api", `${satellite.apiVersion} ${satellite.extensionId} ${satellite.viewId}`);
  satellite.onContext((next) => {
    showContext(next);
    line("context-change", next.workspace?.name ?? "none");
  });
  satellite.onTheme(() => {
    showTheme();
    line("theme-change", satellite.theme().type);
  });
  satellite.store.onChange((change) => {
    line("store-change", `${change.name} ${change.shared}`);
  });
  const note = await satellite.store.read("note.md");
  document.getElementById("note").value = note ?? "";
  await outcome("write", () => satellite.store.write("round.md", "round trip"));
  await outcome("read", () => satellite.store.read("round.md"));
  await outcome("shared-write", () =>
    satellite.store.write("shared.json", '{"shared":true}', { shared: true }),
  );
  await outcome("shared-list", () => satellite.store.list({ shared: true }));
  await outcome("shared-remove", () => satellite.store.remove("shared.json", { shared: true }));
  await outcome("shared-after", () => satellite.store.list({ shared: true }));
  await outcome("missing", () => satellite.store.read("missing.txt"));
  await outcome("bad-name", () => satellite.store.write("../climb.md", "no"));
  await outcome("bad-kind", () => satellite.store.write("script.js", "no"));
  await outcome("too-big", () => satellite.store.write("big.txt", "x".repeat(1024 * 1024 + 1)));
  await outcome("copy-unpressed", () => satellite.copy("not pressed"));
  line("ready", "done");
}

document.getElementById("save").addEventListener("click", () => {
  void outcome("save", () =>
    satellite.store.write("note.md", document.getElementById("note").value),
  );
});
document.getElementById("copy").addEventListener("click", () => {
  void outcome("copy", () => satellite.copy(document.getElementById("note").value));
});
document.getElementById("open").addEventListener("click", () => {
  void outcome("open", () => satellite.open("https://example.com/docs"));
});
satellite.onHide(() =>
  satellite.store.write("hidden.md", document.getElementById("note").value || "hidden"),
);
void start();
