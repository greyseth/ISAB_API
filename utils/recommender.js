// Job recommender: content-based filtering on skills.
//
// For one student and a list of jobs it works out how well the student's skills
// cover what each job asks for:
//
//   1. Skills are normalized ("Node.js" and "node" count as the same skill).
//   2. Every skill gets an IDF weight computed over all jobs being searched:
//        idf(skill) = ln((N + 1) / (jobs asking for the skill + 1)) + 1
//      so a rare skill that matches says more than one that nearly every job asks for.
//   3. skill coverage = (IDF weight of the job's skills the student has)
//                       / (IDF weight of all the skills the job asks for)
//   4. If the role of the job is similar to one of the job titles the student
//      said they want, the job gets a small bonus.
//        score = 0.8 * skill coverage + 0.2 * title match
//   5. A job is "recommended" when the student matches at least one of its
//      skills and the score is at least RECOMMEND_THRESHOLD.

const SKILL_WEIGHT = 0.8;
const TITLE_WEIGHT = 0.2;
const RECOMMEND_THRESHOLD = 0.25;
const TITLE_SIMILARITY = 0.6;

const SKILL_ALIASES = {
  js: "javascript",
  ts: "typescript",
  py: "python",
  golang: "go",
  postgres: "postgresql",
  k8s: "kubernetes",
  csharp: "c#",
  cpp: "c++",
};

// "Node.js" -> "node", "React JS" -> "react", "JS" -> "javascript"
function normalizeSkill(skill) {
  let s = String(skill ?? "")
    .toLowerCase()
    .replace(/[\s._-]+/g, "")
    .replace(/[^a-z0-9+#]/g, "");
  if (s.length > 4 && s.endsWith("js")) s = s.slice(0, -2);
  return SKILL_ALIASES[s] ?? s;
}

const STOP_WORDS = new Set(["a", "an", "and", "or", "of", "the", "for", "to", "in", "at", "with"]);
// words that describe the seniority, not the kind of work
const LEVEL_WORDS = new Set([
  "intern", "internship", "trainee", "junior", "jr", "senior", "sr", "lead",
  "staff", "principal", "entry", "level", "fresh", "graduate",
]);
const ROLE_SYNONYMS = {
  engineer: "developer",
  programmer: "developer",
  dev: "developer",
  frontend: "frontend",
  fe: "frontend",
  backend: "backend",
  be: "backend",
  fullstack: "fullstack",
};

// "Full-Stack Web Developer (Intern)" -> Set { "fullstack", "web", "developer" }
function roleTokens(role) {
  const cleaned = String(role ?? "")
    .toLowerCase()
    .replace(/full[\s-]*stack/g, "fullstack")
    .replace(/front[\s-]*end/g, "frontend")
    .replace(/back[\s-]*end/g, "backend");

  const tokens = new Set();
  for (let word of cleaned.split(/[^a-z0-9+#]+/)) {
    if (!word || STOP_WORDS.has(word) || LEVEL_WORDS.has(word)) continue;
    if (word.length > 3 && word.endsWith("s")) word = word.slice(0, -1); // designers -> designer
    tokens.add(ROLE_SYNONYMS[word] ?? word);
  }
  return tokens;
}

// share of the words two roles have in common, 0 to 1
function roleSimilarity(a, b) {
  const ta = a instanceof Set ? a : roleTokens(a);
  const tb = b instanceof Set ? b : roleTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;

  let shared = 0;
  ta.forEach((t) => tb.has(t) && shared++);
  return shared / Math.max(ta.size, tb.size);
}

// profile: { skills: string[], titles: string[] } (the student's resume)
function buildProfile(profile) {
  return {
    skills: new Set((profile?.skills ?? []).map(normalizeSkill).filter(Boolean)),
    titles: (profile?.titles ?? []).map(roleTokens).filter((t) => t.size > 0),
  };
}

// jobs: rows with `role` and `skill_list` (array of skill names)
// returns the same jobs with `match_score` (0 to 1), `matched_skills` and `recommended`
function recommend(jobs, rawProfile) {
  const profile = buildProfile(rawProfile);

  const prepared = jobs.map((job) => ({
    job,
    skills: new Map(
      (job.skill_list ?? [])
        .map((name) => [normalizeSkill(name), name])
        .filter(([key]) => key),
    ),
    tokens: roleTokens(job.role),
  }));

  // how many jobs ask for each skill
  const df = new Map();
  prepared.forEach(({ skills }) =>
    skills.forEach((_, key) => df.set(key, (df.get(key) ?? 0) + 1)),
  );
  const idf = (key) => Math.log((prepared.length + 1) / ((df.get(key) ?? 0) + 1)) + 1;

  return prepared.map(({ job, skills, tokens }) => {
    let total = 0;
    let got = 0;
    const matched = [];

    skills.forEach((name, key) => {
      const weight = idf(key);
      total += weight;
      if (profile.skills.has(key)) {
        got += weight;
        matched.push(name);
      }
    });

    const coverage = total > 0 ? got / total : 0;
    const titleMatch = profile.titles.some(
      (title) => roleSimilarity(title, tokens) >= TITLE_SIMILARITY,
    );

    // the title only adds to a job the student already has skills for
    const score =
      matched.length > 0 ? SKILL_WEIGHT * coverage + (titleMatch ? TITLE_WEIGHT : 0) : 0;

    return {
      ...job,
      match_score: Math.round(score * 100) / 100,
      matched_skills: matched,
      recommended: matched.length > 0 && score >= RECOMMEND_THRESHOLD,
    };
  });
}

module.exports = {
  recommend,
  normalizeSkill,
  roleTokens,
  roleSimilarity,
  RECOMMEND_THRESHOLD,
};
