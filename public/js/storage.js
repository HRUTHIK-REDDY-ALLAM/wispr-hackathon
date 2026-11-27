// Saves the class on this device (localStorage). Falls back to memory if storage is blocked.

import { SAMPLE_STUDENTS } from './data.js';

const KEY = 'vaachak.class.v1';
let memory = null;

function fresh() {
  return { students: structuredClone(SAMPLE_STUDENTS) };
}

export function loadClass() {
  if (memory) return memory;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    memory = saved && Array.isArray(saved.students) ? saved : fresh();
  } catch {
    memory = fresh();
  }
  return memory;
}

export function saveClass() {
  try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* storage full or blocked */ }
}

export function resetClass() {
  memory = fresh();
  saveClass();
  return memory;
}

export function getStudent(id) {
  return loadClass().students.find((s) => s.id === id);
}

export function addStudent({ name, grade, language }) {
  const student = { id: `s${Date.now().toString(36)}`, name, grade, language, level: null, history: [] };
  loadClass().students.push(student);
  saveClass();
  return student;
}

export function removeStudent(id) {
  const cls = loadClass();
  cls.students = cls.students.filter((s) => s.id !== id);
  saveClass();
}

export function addResult(studentId, result) {
  const student = getStudent(studentId);
  if (!student) return null;
  student.history.unshift(result);
  student.level = result.level;
  saveClass();
  return result;
}
