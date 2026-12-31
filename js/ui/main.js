/* Bio-Crypt Vault: wiring. Creates the audit log, the Gate (persistent, SIMULATION ONLY),
 * the input provider and the access flow, then initialises the panels.
 */
(function (BC) {
  'use strict';

  var audit = BC.createAudit();
  var gate = BC.createGate({ audit: audit, autoSweepMs: 1000, source: 'simulated' });
  var provider = BC.createSimulatedProvider();   // later: BC.createWebSerialProvider()

  var app = { audit: audit, gate: gate, provider: provider };
  BC.app = app;

  // Another tab changed the Gate state: reload it so lockouts stay consistent.
  window.addEventListener('storage', function (e) { if (e.key === gate.STATE_KEY) gate.reload(); });

  BC.panels.challenge.init(app);
  app.flow = BC.createAccessFlow({ gate: gate, provider: provider, audit: audit, ui: app.flowUI });
  BC.panels.simulator.init(app);
  BC.panels.risk.init(app);
  BC.panels.vault.init(app);
  BC.panels.confidential.init(app);
  BC.panels.accounts.init(app);
  BC.panels.audit.init(app);
  BC.panels.settings.init(app);

  if (location.hash === '#selftest') app.runTests(location.search.indexOf('full') >= 0);
})(window.BC = window.BC || {});
