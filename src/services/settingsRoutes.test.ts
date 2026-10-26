import test from "node:test";
import assert from "node:assert/strict";
import { resolveRoute, rolePages, liveRolePages, indicatorResultsHref, resultsParentFor } from "../roles/config.ts";

test("settings and legacy accounts share both modes without granting teacher/student access", () => {
  for (const mode of ["prototype", "live"] as const) {
    for (const role of ["bureau", "school"] as const) {
      assert.deepEqual(resolveRoute(`#${role}/waves`, role, mode), {
        page: "waves",
        denied: false,
      });
      assert.deepEqual(
        resolveRoute(`#${role}/settings?tab=audit`, role, mode),
        { page: "settings", denied: false },
      );
      assert.deepEqual(resolveRoute(`#${role}/accounts`, role, mode), {
        page: "settings",
        denied: false,
      });
      assert.equal(
        resolveRoute(
          `#${role === "bureau" ? "school" : "bureau"}/accounts`,
          role,
          mode,
        ).denied,
        true,
      );
    }
    for (const role of ["teacher", "student"] as const) {
      assert.equal(resolveRoute(`#${role}/accounts`, role, mode).denied, true);
      assert.equal(resolveRoute(`#${role}/settings`, role, mode).denied, true);
      assert.equal(resolveRoute(`#${role}/waves`, role, mode).denied, true);
    }
  }
  for (const catalog of [rolePages, liveRolePages])
    for (const role of ["bureau", "school"] as const) {
      assert.equal(catalog[role].filter((p) => p.id === "settings").length, 1);
      assert.equal(
        catalog[role].some((p) => p.id === "accounts"),
        false,
      );
    }
  assert.deepEqual(resolveRoute("#bureau/students", "bureau", "live"), {
    page: "students",
    denied: false,
  });
});

test("indicator management stays bureau-only and scoped results are shared in both modes", () => {
  for (const mode of ["prototype", "live"] as const) {
    for (const role of ["bureau", "school", "teacher", "student"] as const) {
      assert.equal(
        resolveRoute(`#${role}/indicators`, role, mode).denied,
        role !== "bureau",
      );
      assert.deepEqual(
        resolveRoute(`#${role}/indicator-results?waveId=w1`, role, mode),
        { page: "indicator-results", denied: false },
      );
      assert.deepEqual(
        resolveRoute(indicatorResultsHref(role, { waveId: "w1" }), role, mode),
        { page: "indicator-results", denied: false },
      );
      const catalog = mode === "live" ? liveRolePages : rolePages;
      assert.equal(catalog[role].some((p) => p.id === "indicator-results"), false);
      assert.equal(catalog[role].some((p) => p.id === resultsParentFor(role)), true);
      assert.notEqual(resolveRoute(`#${role}/${catalog[role][0].id}?tab=results`, role, mode).page, "indicator-results");
      assert.equal(
        resolveRoute(
          `#${role === "bureau" ? "school" : "bureau"}/indicator-results`,
          role,
          mode,
        ).denied,
        true,
      );
    }
  }
});

test('real collection is shared for bureau school teacher and denied to students in both modes', () => {
  for (const mode of ['prototype','live'] as const) {
    for (const role of ['bureau','school','teacher'] as const) {
      assert.deepEqual(resolveRoute(`#${role}/collection?record=task-123`,role,mode),{page:'collection',denied:false});
      assert.equal((mode==='live'?liveRolePages:rolePages)[role].filter(p=>p.id==='collection').length,1);
    }
    assert.equal(resolveRoute('#student/collection','student',mode).denied,true);
    assert.equal(resolveRoute('#bureau/collection','school',mode).denied,true);
  }
});

test('bureau analysis resolves in both modes and rejects other role paths', () => {
  for (const mode of ['prototype', 'live'] as const) {
    assert.deepEqual(resolveRoute('#bureau/analysis', 'bureau', mode), {page:'analysis',denied:false});
    for (const role of ['school','teacher','student'] as const)
      assert.equal(resolveRoute('#bureau/analysis', role, mode).denied,true);
    assert.equal((mode==='live'?liveRolePages:rolePages).bureau.filter(p=>p.id==='analysis').length,1);
  }
});


test('data governance is bureau-only with one menu entry in both modes', () => {
  for (const mode of ['prototype', 'live'] as const) {
    assert.deepEqual(resolveRoute('#bureau/governance', 'bureau', mode), {page:'governance',denied:false});
    for (const role of ['school','teacher','student'] as const) {
      assert.equal(resolveRoute('#bureau/governance', role, mode).denied,true);
      assert.equal(resolveRoute(`#${role}/governance`, role, mode).denied,true);
    }
    assert.equal((mode==='live'?liveRolePages:rolePages).bureau.filter(p=>p.id==='governance').length,1);
  }
});
