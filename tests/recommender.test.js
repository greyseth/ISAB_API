const assert = require("assert");
const { recommend, normalizeSkill, roleSimilarity } = require("../utils/recommender");

// skill normalization
assert.strictEqual(normalizeSkill("Node.js"), "node");
assert.strictEqual(normalizeSkill("React JS"), "react");
assert.strictEqual(normalizeSkill("JS"), "javascript");
assert.strictEqual(normalizeSkill("  PostgreSQL "), "postgresql");
assert.strictEqual(normalizeSkill("C++"), "c++");
assert.strictEqual(normalizeSkill("C#"), "c#");
assert.strictEqual(normalizeSkill("javascript"), "javascript");

const jobs = [
  { id_job: 1, role: "Full-Stack Web Developer", skill_list: ["React", "Node.js", "PostgreSQL"] },
  { id_job: 2, role: "UI/UX Designer", skill_list: ["Figma", "Photoshop"] },
  { id_job: 3, role: "Frontend Developer (Intern)", skill_list: ["React", "CSS", "HTML", "JavaScript"] },
  { id_job: 4, role: "Data Analyst", skill_list: ["Python", "SQL", "Excel"] },
  { id_job: 5, role: "Backend Engineer", skill_list: ["Node", "SQL", "Docker", "Redis", "Kafka"] },
];
const student = { skills: ["react", "HTML", "CSS", "JS", "Node.js"], titles: ["Web Developer"] };
const out = Object.fromEntries(recommend(jobs, student).map((j) => [j.id_job, j]));
for (const id in out) console.log(id, out[id].role.padEnd(28), "score", out[id].match_score, "rec", out[id].recommended, "matched", out[id].matched_skills.join("|"));

assert.ok(out[1].recommended && out[3].recommended, "web jobs recommended");
assert.ok(!out[2].recommended && out[2].match_score === 0, "designer job not recommended");
assert.ok(!out[4].recommended, "data job not recommended");
assert.ok(out[3].match_score > out[1].match_score, "frontend job (4 of 4 skills) outranks fullstack (2 of 3)");
// student with nothing
assert.ok(recommend(jobs, { skills: [], titles: [] }).every((j) => !j.recommended));
assert.ok(recommend(jobs, undefined).every((j) => !j.recommended));
// job without skills never crashes
assert.doesNotThrow(() => recommend([{ role: "X" }], student));
// role similarity
assert.ok(roleSimilarity("Web Developer", "Full-Stack Web Developer") >= 0.6);
assert.ok(roleSimilarity("Frontend Developer", "Backend Developer") < 0.6);
console.log("ALL RECOMMENDER TESTS PASSED");
