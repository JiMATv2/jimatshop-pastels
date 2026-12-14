import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

import { FullPageSpinner } from "./components/layout/FullPageSpinner";
import { initAppConfig } from "./lib/config/configService";
import { initOta, syncOtaAndResourcesOnStartup, type OtaStartupStatus } from "./lib/ota/otaService";
import { initSqlite } from "./lib/sqlite/sqlite";
import { seedCatalogIfEmpty } from "./lib/catalog/seed";
import { ensureLocationSchema } from "./lib/location/storage";
import { notificationService } from "./lib/notifications/notificationService";
import { initNativeSafeArea } from "./lib/native/safeArea";

const root = createRoot(document.getElementById("root")!);

function renderStartupStatus(status?: OtaStartupStatus) {
  if (!status || status.phase === "checking") {
    root.render(
      <FullPageSpinner
        title="Checking for updates..."
        description="Please wait a moment while we prepare the app."
      />,
    );
    return;
  }

  if (status.phase === "downloading") {
    root.render(
      <FullPageSpinner
        title={status.mandatory ? `Mandatory update (v${status.version})` : `Updating to v${status.version}...`}
        description="Downloading the latest version. Please keep the app open."
      />,
    );
    return;
  }

  root.render(
    <FullPageSpinner
      title={`Applying update (v${status.version})...`}
      description="Restarting with the latest version."
    />,
  );
}

async function bootstrap() {
  renderStartupStatus();
  await initAppConfig();
  void initOta();
  // Check OTA endpoint early for remote resource overrides & mandatory OTA bundles
  await syncOtaAndResourcesOnStartup(renderStartupStatus);
  await initNativeSafeArea();

  // For browser debugging, this sets up jeep-sqlite + WASM + IndexedDB store.
  // For Android/iOS, it no-ops and uses the native SQLite engine.
  await initSqlite();
  await seedCatalogIfEmpty();
  await ensureLocationSchema();
  notificationService.init();

  root.render(<App />);
}

bootstrap().catch((err) => {
  console.error("Bootstrap failed", err);
  root.render(<App />);
});
