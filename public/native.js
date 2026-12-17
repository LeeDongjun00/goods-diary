window.addEventListener("message", event => {
  if (event.source || event.ports.length !== 1) return;
  if (event.data === "GoodsDiarySync" && location.hostname === "appassets.androidplatform.net")
    window.GoodsDiarySync = event.ports[0];
  if (event.data === "MoayoAlerts") {
    window.MoayoAlerts = event.ports[0];
    window.MoayoAlerts.onmessage = e => {
      const reply = JSON.parse(e.data);
      window.dispatchEvent(new CustomEvent("alert-settings",{detail:reply}));
    };
  }
});
