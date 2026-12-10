/**
 * Regression tests for the `cortextos enable` half-state WARN (bootVetoWarning).
 *
 * Context: `cortextos enable` writes ONLY the instance roster
 * (enabled-agents.json). The daemon boot gate (discoverAndStart in
 * agent-manager.ts) skips an agent whose per-agent config.json `enabled` is
 * false, and it checks that flag BEFORE the roster, so a roster `true` cannot
 * override it. Nothing in the codebase ever writes config.json.enabled=false,
 * so a false is always a deliberate operator veto. enable therefore warns on
 * the half-state and, critically, never clears the veto (a veto that survives
 * automated re-enables is the whole point).
 *
 * These tests lock in: (1) the WARN fires on exactly config.json.enabled===false,
 * (2) it is silent otherwise, (3) it never throws on a missing/unparseable file,
 * and (4) it is READ-ONLY - it never mutates config.json.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { bootVetoWarning } from '../../../src/cli/enable-agent';

describe('enable half-state: bootVetoWarning', () => {
  let tmp: string;
  let configPath: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cortextos-boot-veto-'));
    configPath = join(tmp, 'config.json');
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('warns when config.json.enabled === false (the boot veto)', () => {
    writeFileSync(configPath, JSON.stringify({ agent_name: 'x', enabled: false }));
    const warn = bootVetoWarning('x', configPath);
    expect(warn).not.toBeNull();
    expect(warn).toContain('BOOT VETO');
    expect(warn).toContain('"x"');
    // names the durable remedy, not a restart
    expect(warn).toContain('config.json');
    expect(warn).toContain('next daemon restart');
  });

  it('is silent when config.json.enabled === true', () => {
    writeFileSync(configPath, JSON.stringify({ agent_name: 'x', enabled: true }));
    expect(bootVetoWarning('x', configPath)).toBeNull();
  });

  it('is silent when config.json has no enabled key (default-on, not a veto)', () => {
    writeFileSync(configPath, JSON.stringify({ agent_name: 'x', crons: [] }));
    expect(bootVetoWarning('x', configPath)).toBeNull();
  });

  it('does NOT warn on a falsy-but-not-false value (strict === false only)', () => {
    // enabled: 0 / null / undefined are not the explicit veto the boot gate checks
    writeFileSync(configPath, JSON.stringify({ agent_name: 'x', enabled: null }));
    expect(bootVetoWarning('x', configPath)).toBeNull();
  });

  it('is silent and does not throw when config.json is missing', () => {
    expect(() => bootVetoWarning('x', configPath)).not.toThrow();
    expect(bootVetoWarning('x', configPath)).toBeNull();
  });

  it('is silent and does not throw when config.json is unparseable', () => {
    writeFileSync(configPath, 'not json {{{');
    expect(() => bootVetoWarning('x', configPath)).not.toThrow();
    expect(bootVetoWarning('x', configPath)).toBeNull();
  });

  it('is READ-ONLY - never mutates config.json (even on the veto path)', () => {
    const original = JSON.stringify({ agent_name: 'x', enabled: false, crons: [] }, null, 2);
    writeFileSync(configPath, original);
    const warn = bootVetoWarning('x', configPath);
    expect(warn).not.toBeNull(); // confirm we exercised the veto branch
    expect(readFileSync(configPath, 'utf-8')).toBe(original); // byte-identical
  });
});
