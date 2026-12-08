import assert from "node:assert/strict";
import { test } from "node:test";

import { Classes } from "../server/classes.ts";
import { MemoryKV, Social } from "../server/social.ts";

const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

async function setup() {
  const kv = new MemoryKV();
  const social = new Social(kv);
  const classes = new Classes(kv);
  const prof = (await social.register("sensei", "Prof. Tanaka", "correct-horse")).user;
  const ken = (await social.register("ken", "Ken Sato", "battery-staple")).user;
  const yui = (await social.register("yui", "Yui Mori", "battery-staple")).user;
  return { classes, prof, ken, yui };
}

test("professor creates a class, students join by code, roster uses their photos", async () => {
  const { classes, prof, ken, yui } = await setup();
  const created = await classes.create(prof, "Academic Writing (ENG210)");
  assert.match(created.code, /^[A-Z2-9]{6}$/);
  await assert.rejects(classes.join(ken, "WRONG1"), /No class has that code/);
  await classes.setMyPhoto(ken, PHOTO);
  await assert.rejects(classes.setMyPhoto(ken, "javascript:alert(1)"), /JPEG or PNG/);
  await classes.join(ken, created.code.toLowerCase(), "S1234");
  await classes.join(yui, created.code);
  await classes.addStudent(prof, created.id, { name: "Haruto Ito", studentNo: "S9999", photo: PHOTO });
  const roster = await classes.roster(prof, created.id);
  assert.deepEqual(roster.map((s) => [s.name, s.source, Boolean(s.photo)]), [["Haruto Ito", "manual", true], ["Ken Sato", "app", true], ["Yui Mori", "app", false]]);
  await assert.rejects(classes.roster(ken, created.id), /Only the professor/);
  assert.deepEqual((await classes.list(ken)).enrolled.map((c) => c.teacherName), ["Prof. Tanaka"]);
  assert.equal((await classes.list(prof)).teaching[0].code, created.code);
});

test("swipe attendance is saved per student; students only see their own record", async () => {
  const { classes, prof, ken, yui } = await setup();
  const { id, code } = await classes.create(prof, "Stats");
  await classes.join(ken, code);
  await classes.join(yui, code);
  const session = await classes.startSession(prof, id, "Week 1", "2026-12-08");
  await assert.rejects(classes.mark(ken, id, session.id, [{ student: ken.id, status: "present" }]), /Only the professor/);
  await classes.mark(prof, id, session.id, [{ student: ken.id, status: "present" }, { student: yui.id, status: "late" }, { student: "x", status: "bogus" }]);
  await classes.mark(prof, id, session.id, [{ student: yui.id, status: "absent" }]); // changed their mind
  const second = await classes.startSession(prof, id, "Week 2", "2026-12-15");
  await classes.mark(prof, id, second.id, [{ student: ken.id, status: "absent" }]);
  await classes.unmark(prof, id, second.id, ken.id);
  const report = await classes.attendance(prof, id);
  assert.deepEqual(report.sessions.map((s) => [s.title, s.counts.present, s.counts.absent]), [["Week 2", 0, 0], ["Week 1", 1, 1]]);
  assert.deepEqual(report.students.map((s) => [s.name, s.present, s.absent]), [["Ken Sato", 1, 0], ["Yui Mori", 0, 1]]);
  const mine = await classes.attendance(yui, id);
  assert.deepEqual(mine.mine.map((m) => m.status), ["not marked", "absent"]);
  assert.equal(mine.students, undefined);
});

test("notes and files: professor posts, students read, size limits enforced", async () => {
  const { classes, prof, ken, yui } = await setup();
  const { id, code } = await classes.create(prof, "Biology");
  await classes.join(ken, code);
  const data = Buffer.from("%PDF-1.4 lecture slides").toString("base64");
  const note = await classes.postNote(prof, id, { title: "Lecture 3 slides", body: "Read before Thursday", file: { name: "lecture3.pdf", type: "application/pdf", data } });
  await assert.rejects(classes.postNote(ken, id, { title: "hack" }), /Only the professor/);
  await assert.rejects(classes.postNote(prof, id, { title: "big", file: { name: "big.bin", type: "x", data: "A".repeat(4_300_000) } }), /up to 3 MB/);
  const view = await classes.notes(ken, id);
  assert.equal(view.class.code, undefined); // students don't get the join code
  assert.deepEqual(view.notes.map((n) => [n.title, n.file?.name]), [["Lecture 3 slides", "lecture3.pdf"]]);
  assert.equal((await classes.file(ken, id, note.id)).data, data);
  await assert.rejects(classes.notes(yui, id), /Join this class first/);
  await classes.deleteNote(prof, id, note.id);
  assert.equal((await classes.notes(prof, id)).notes.length, 0);
});
