function show(context) {
  document.getElementById("workspace").textContent = context.workspace?.name ?? "none";
}

const log = document.getElementById("log");

function line(key, text) {
  const item = document.createElement("li");
  item.dataset.line = key;
  item.textContent = `${key} ${text}`;
  log.append(item);
}

satellite.onContext(show);
satellite.store.onChange((change) => {
  line("store-change", `${change.name} ${change.shared}`);
});
document.getElementById("write").addEventListener("click", () => {
  void satellite.store.write("board.md", "from the board").then(
    () => line("write", "ok"),
    (error) => line("write", `refused ${error.code}`),
  );
});
void satellite.context().then(show);
