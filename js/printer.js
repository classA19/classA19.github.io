// Printer access. Two implementations with the same surface:
//   RealPrinter — Brady Web SDK over Web Bluetooth (M211 and friends)
//   SimPrinter  — fake printer for testing the whole flow with no hardware
//
// Surface: connect(), disconnect(), printImage(img, copies, cutOption),
// feed(), cut(), isConnected, snapshot() -> status object for the UI.

const OWNER_KEY = 'blp.m211OwnerId';

export class RealPrinter {
  constructor(onUpdate, onStep) {
    this.onUpdate = onUpdate || (() => {});
    this.onStep = onStep || (() => {});
    this.sdk = null;
    this.connected = false;
  }

  async _load() {
    if (this.sdk) return this.sdk;
    const mod = await import('brady-web-sdk');
    const BradySdk = mod.default || mod;
    // Second constructor argument false: opt out of Brady analytics.
    this.sdk = new BradySdk(() => this.onUpdate(this.snapshot()), false);
    return this.sdk;
  }

  supported() {
    return typeof navigator !== 'undefined' && !!navigator.bluetooth;
  }

  async connect() {
    const sdk = await this._load();
    if (!sdk.isSupportedBrowser()) throw new Error('This browser does not support Web Bluetooth.');
    // SDK facts (from the vendored bundle, verified 2026-12-08):
    // showDiscoveredBleDevices() takes NO argument and returns a BOOLEAN.
    // The SDK keeps the printer ownership id itself in
    // localStorage["ownershipID"]; a stale one can poison pairing, which
    // is what resetLink() clears.
    this.onStep('Opening the printer picker…');
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(
        'The printer did not answer within 60 seconds. Reset the printer link and try again.')), 60000);
    });
    let result;
    try {
      result = await Promise.race([sdk.showDiscoveredBleDevices(), timeout]);
    } finally {
      clearTimeout(timer);
    }
    this.onStep('Picker finished. Printer reports: ' +
      (sdk.status || 'no status') + (sdk.message ? ' — ' + sdk.message : ''));
    this.connected = !!sdk.isConnected();
    this.onUpdate(this.snapshot());
    return this.connected;
  }

  async resetLink() {
    try { await this.disconnect(); } catch { /* not connected */ }
    localStorage.removeItem('ownershipID');
    localStorage.removeItem(OWNER_KEY);
    this.connected = false;
    this.onUpdate(this.snapshot());
  }

  async disconnect() {
    if (this.sdk) await this.sdk.disconnect();
    this.connected = false;
    this.onUpdate(this.snapshot());
  }

  async printImage(img, copies, cutOption) {
    const sdk = await this._load();
    // printBitmap silently returns false when the SDK has not yet learned
    // the supply dimensions from the printer (they stream in over the
    // first seconds after connect). Wait for them before printing.
    for (let i = 0; i < 24 && (sdk.substrateWidth == null || sdk.substrateHeight == null); i++) {
      await new Promise((r) => setTimeout(r, 500));
    }
    if (copies && copies > 0) sdk.setCopies(parseInt(copies, 10));
    sdk.setCutOption(cutOption ?? 0);
    // Same call shape as Brady's official demo: printBitmap(image, 0.2, 0.0).
    const ok = await sdk.printBitmap(img, 0.2, 0.0);
    if (!ok) {
      throw new Error(sdk.message ||
        `Print failed. model=${sdk.printerModel} supply=${sdk.supplyName} ` +
        `w=${sdk.substrateWidth} h=${sdk.substrateHeight} status=${sdk.status}`);
    }
    return true;
  }

  async feed() { const sdk = await this._load(); return sdk.feed(); }
  async cut() { const sdk = await this._load(); return sdk.cut(); }

  snapshot() {
    const s = this.sdk;
    if (!s) return { connected: false };
    return {
      connected: this.connected,
      status: s.status,
      message: s.message,
      name: s.printerName,
      model: s.printerModel,
      battery: s.batteryLevelPercentage,
      charging: s.isAcConnected,
      supplyName: s.supplyName,
      supplyRemaining: s.supplyRemainingPercentage,
      widthIn: s.substrateWidth ? parseFloat(s.substrateWidth) : undefined,
      dpi: s.dotsPerInch ? parseInt(s.dotsPerInch, 10) : undefined,
      dieCut: s.mediaIsDieCut,
    };
  }
}

export class SimPrinter {
  constructor(onUpdate) {
    this.onUpdate = onUpdate || (() => {});
    this.connected = false;
    this.printed = 0;
  }

  supported() { return true; }

  async connect() {
    await new Promise((r) => setTimeout(r, 500));
    this.connected = true;
    this.onUpdate(this.snapshot());
    return true;
  }

  async disconnect() {
    this.connected = false;
    this.onUpdate(this.snapshot());
  }

  async resetLink() { await this.disconnect(); }

  async printImage() {
    if (!this.connected) throw new Error('Simulated printer is not connected.');
    await new Promise((r) => setTimeout(r, 900));
    this.printed += 1;
    this.onUpdate(this.snapshot());
    return true;
  }

  async feed() { return this.connected; }
  async cut() { return this.connected; }

  snapshot() {
    return {
      connected: this.connected,
      status: this.connected ? 'Ready' : 'Disconnected',
      name: 'SIM-M211',
      model: 'M211 (simulated)',
      battery: 87,
      supplyName: 'M21-750-499',
      supplyRemaining: 64,
      widthIn: 0.75,
      dpi: 203,
      printed: this.printed,
    };
  }
}
