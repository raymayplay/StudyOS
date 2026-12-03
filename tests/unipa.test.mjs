import assert from "node:assert/strict";
import fs from "node:fs";
import { Module } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import ts from "typescript";

const testDirectory = path.dirname(fileURLToPath(import.meta.url));

function loadTypeScript(relativePath) {
  const filename = path.join(testDirectory, "..", relativePath);
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const loaded = new Module(filename);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded._compile(compiled, filename);
  return loaded.exports;
}

const { gridRowsFromTables, makeMeeting, matchDay, parseCourseRows } = loadTypeScript("lib/unipa.ts");

test("weekday names are recognized in English and Japanese forms", () => {
  assert.equal(matchDay("Tue"), 2);
  assert.equal(matchDay("Thursday"), 4);
  assert.equal(matchDay("月"), 1);
  assert.equal(matchDay("水曜"), 3);
  assert.equal(matchDay("金曜日"), 5);
  assert.equal(matchDay("(土)"), 6);
  assert.equal(matchDay("Room"), undefined);
});

test("UNIPA periods convert to YGU and iCLA class times", () => {
  assert.deepEqual(makeMeeting("Tue 3", "ygu")[0], { dayOfWeek: 2, startTime: "13:00", endTime: "14:45", location: "", instructor: "" });
  assert.equal(makeMeeting("月曜 2限", "ygu")[0].startTime, "10:25");
  assert.equal(makeMeeting("金3", "ygu")[0].startTime, "13:00");
  assert.equal(makeMeeting("水 ２時限", "icla")[0].endTime, "11:40");
  assert.deepEqual(makeMeeting("Wed 9:00-10:30", "ygu")[0], { dayOfWeek: 3, startTime: "09:00", endTime: "10:30", location: "", instructor: "" });
  assert.deepEqual(makeMeeting("No schedule", "ygu"), []);
});

test("copied UNIPA rows become courses and duplicate rows merge meetings", () => {
  const courses = parseCourseRows([
    "Course code\tCourse name\tInstructor\tDay / period\tRoom",
    "DATA100\tIntroduction to Computer Science\tParida\tTue 3\tC201",
    "DATA100\tIntroduction to Computer Science\tParida\tThu 3\tC201",
    "ENG210\tAcademic Writing\tSmith\tMon 1\tB105",
  ].join("\n"), "ygu");
  assert.equal(courses.length, 2);
  assert.equal(courses[0].code, "DATA100");
  assert.deepEqual(courses[0].meetings.map((meeting) => meeting.dayOfWeek), [2, 4]);
  assert.equal(courses[1].meetings[0].startTime, "08:30");
  assert.equal(courses[1].meetings[0].location, "B105");
});

test("UNIPA timetable grids become one class per row with YGU times", () => {
  const grid = [
    "時限\t月\t火\t水\t木\t金",
    "1限\tENG210 | Academic Writing | B105\t\t\t\t",
    "3限\t\tDATA100 | Introduction to Computer Science | C201 | Parida\t\tDATA100 | Introduction to Computer Science | C201 | Parida\t",
    "4限\t-\t\t統計学 | 講義室3\t\t",
  ].join("\n");
  const courses = parseCourseRows(gridRowsFromTables(`Other table\tx\n\n${grid}`), "ygu");
  const byCode = Object.fromEntries(courses.map((course) => [course.code, course]));
  assert.deepEqual(byCode.ENG210.meetings.map((m) => [m.dayOfWeek, m.startTime, m.location]), [[1, "08:30", "B105"]]);
  assert.deepEqual(byCode.DATA100.meetings.map((m) => [m.dayOfWeek, m.startTime]), [[2, "13:00"], [4, "13:00"]]);
  assert.ok(courses.some((course) => course.name === "統計学" && course.meetings[0].dayOfWeek === 3 && course.meetings[0].startTime === "14:55"));
  assert.equal(gridRowsFromTables("Course\tName\nDATA100\tIntro"), "");
});
