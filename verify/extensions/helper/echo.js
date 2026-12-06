const log = document.getElementById("log");

function line(key, text) {
  const item = document.createElement("li");
  item.dataset.line = key;
  item.textContent = `${key} ${text}`;
  log.append(item);
}

async function start() {
  await satellite.context();
  const { helper } = satellite;
  line("helper", helper === null ? "none" : "yes");
  helper.onMessage((message) => {
    line("message", JSON.stringify(message));
  });
  helper.onExit(() => {
    line("exit", "yes");
  });
  document.getElementById("send").addEventListener("click", () => {
    void helper.send({ say: "hello" });
  });
  document.getElementById("crash").addEventListener("click", () => {
    void helper.send({ crash: true });
  });
  document.getElementById("restart").addEventListener("click", () => {
    void helper.restart();
  });
}

void start();
