function show(context) {
  document.getElementById("workspace").textContent = context.workspace?.name ?? "none";
}

satellite.onContext(show);
void satellite.context().then(show);
