# ISAB API

Base URL: `http://localhost:3001`

## Authentication

Protected endpoints require a bearer token:

```http
Authorization: Bearer <auth_token>
```

The token is returned by `POST /user/register` and `POST /user/login`, and expires after 30 days.

## Endpoints

| Method | Endpoint | Authentication | Required input | Optional input | Target output |
|---|---|---|---|---|---|
| `GET` | `/` | No | None | None | Plain text: `ISAB API is running` |
| `GET` | `/img/:filename` | No | Path `filename` | None | The uploaded image file from `uploads` |
| `POST` | `/user/register` | No | JSON `role` (`"student"` or a company-role value), plus: for `role: "student"`, `nim` and `password`; otherwise `first_name`, `last_name`, `email`, `phone`, and `password` | None | `201` with `{ "auth_token": "<JWT>" }`; `400` for missing parameters, `404` for an unknown student NIM, or `500` on server/database error |
| `POST` | `/user/login` | No | JSON `role`, `password`, plus `nim` when `role` is `"student"` or `email` otherwise | None | `200` with `{ "auth_token": "<JWT>" }`; `400` for missing parameters, `401` for a wrong password, `404` for an unknown user, or `500` on server error |
| `GET` | `/user/profile` | Bearer | None | None | `200` with the authenticated user's `{ first_name, last_name, email, phone, date_created }` |
| `PUT` | `/user/profile` | Bearer, `multipart/form-data` | Student: `email`, `address`, `description`, `date_of_birth`, and `profile` file; company user: `first_name`, `last_name`, `email`, and `phone` | None | `200` after updating the authenticated user's profile; `400` for missing fields or `404` if the user was not found |
| `GET` | `/user/profile/validate` | Bearer | None | None | `200` with `{ "id_user": <number>, "picture": "<filename>" }`; `404` if the authenticated user has no matching profile row |
| `GET` | `/user/profile/:id_user` | Bearer | Path `id_user` | None | `200` with `{ first_name, last_name, email, phone, date_created }` for the requested user |
| `GET` | `/user/profile/resume` | Bearer | None | None | `200` with the authenticated user's resume, including `picture`, `education`, and `experience` arrays |
| `GET` | `/user/profile/resume/:id_user` | Bearer | Path `id_user` | None | `200` with the requested user's resume, including `picture`, `education`, and `experience` arrays |
| `GET` | `/user/profile/schedule` | Bearer | None | None | `200` with an array of the authenticated user's schedule-time rows |
| `GET` | `/user/profile/schedule/:id_user` | Bearer | Path `id_user` | None | `200` with an array of the requested user's schedule-time rows |
| `POST` | `/user/profile/schedule` | Bearer | JSON `schedule`: array of objects containing `day`, `time`, and `status` | None | `201` with `{ "id_schedule": <number> }` |
| `GET` | `/user/setup/progress` | Bearer | None | None | `200` with `{ "setup_progress": <1-4>, "id_resume": <number\|null> }`; successful setup POSTs update `setup_progress` to the submitted step; `400` if setup has not started |
| `POST` | `/user/setup/1` | Bearer, `multipart/form-data` | None enforced by middleware | `email`, `address`, `description`, `date_of_birth`, `profile` file, `title` JSON-string array, `skill` JSON-string array, and the personal links `linkedin_url`, `x_url`, `instagram_url`, `youtube_url`, `website_url` (each an `http(s)` link; empty values are saved as `null`) | `201` with no response body after saving personal details; `422` with `{ "error": "Invalid link: <field>" }` when a link is not a valid `http(s)` link |
| `POST` | `/user/setup/2` | Bearer | JSON `id_resume`, `education`: JSON-string array of `{ institution, level, start_date, end_date }` objects | None | `201` with no response body after inserting education |
| `POST` | `/user/setup/3` | Bearer | JSON `id_resume`, `experience`: JSON-string array of `{ institution, type, role, description, location, start_date, end_date, skills }` objects; `skills` is a JSON-string array of skill names | None | `201` with no response body after inserting experience and skills |
| `POST` | `/user/setup/4` | Bearer | Projects data (no project fields are currently implemented) | None | This route is not implemented: it currently produces no defined success response |
| `GET` | `/company` | Bearer | None | None | `200` with the authenticated owner's company object, or `[]` if no company exists |
| `POST` | `/company` | Bearer | JSON `name`, `description`, `founded_date`, `address` | `website_url` | `201` with no response body |
| `PUT` | `/company` | Bearer | JSON `name`, `description`, `founded_date`, `website_url`, `date_updated` | None | `201` with no response body after updating the authenticated owner's company |
| `GET` | `/company/job` | Bearer | None | None | `200` with the authenticated owner's jobs; each row contains `id_job`, `role`, `salary`, `accepting_status` (`false` once an applicant was accepted), `aplicants` (application count), and `date_created`; `404` if the owner has no company |
| `GET` | `/company/application` | Bearer | None | None | `200` with company job applications containing `id_job`, `role`, `work_type`, `id_applicant`, `applicant_name`, `accepted`, and `applied_date` |
| `POST` | `/company/application/accept/:id_application` | Bearer | Path `id_application` | None | `204` with no response body after marking the application accepted and stopping job acceptance |
| `GET` | `/company/:id_company` | No | Path `id_company` | None | `200` with company fields plus `owner_name`, `email`, and `phone`; `404` if not found |
| `POST` | `/job/search` | Bearer | None | JSON `search` string (defaults to an empty string) | `200` with matching job rows containing `id_job`, `role`, `salary`, `location`, `work_type`, `date_created`, `company_name`, `skills`, `skill_count`, `has_applied` (the authenticated user's application count for that job), `working_days` (number of different days of the week in the job's schedule), and the recommender fields `recommended` (boolean), `match_score` (0 to 1) and `matched_skills` (skills of the job that are on the user's resume). See `utils/recommender.js` |
| `POST` | `/job/apply/:id_job` | Bearer | Path `id_job` | None | `201` with no response body after creating a pending application |
| `POST` | `/job` | Bearer | JSON `id_company`, `role`, `salary`, `location`, `description`, `published`, `work_type`, `schedule` array of `{ day, time, status }`, `skill` JSON-string array | None | `201` with `{ "id_job": <number> }` |
| `GET` | `/job/:id_job` | No | Path `id_job` | None | `200` with the job fields, `company_details`, and `skills`; `404` if not found |
| `GET` | `/job/:id_job/schedule` | No | Path `id_job` | None | `200` with an array of schedule-time rows |
| `GET` | `/application` | Bearer | None | None | `200` with the authenticated user's applications, including `id_application`, `accepted`, `date_applied`, `id_job`, `role`, `salary`, `id_company`, and `name` (company name) |

## Common error responses

| Status | Meaning |
|---|---|
| `400` | A required body parameter is missing |
| `401` | No/invalid user authorization for the operation, or an invalid authorization header value |
| `403` | The bearer token is invalid or expired |
| `404` | A referenced user, student, company, job, resume, or application was not found |
| `500` | Database or internal server error; the body is generally `{ "error": <error details> }` |

## Job recommender

`POST /job/search` scores every job against the authenticated user's resume skills (`resume_skill` and the skills of their work experience) and wanted job titles (`resume_title`). The algorithm lives in `utils/recommender.js`:

1. Skills are normalized, so `Node.js`, `node` and `NodeJS` are the same skill.
2. Every skill gets an IDF weight over the jobs being searched: `idf = ln((N + 1) / (jobs asking for the skill + 1)) + 1`, so rare skills count for more than skills nearly every job asks for.
3. Skill coverage = IDF weight of the job's skills the user has / IDF weight of all of the job's skills.
4. `match_score = 0.8 * skill coverage + 0.2 * (1 if the job's role is similar to a job title on the resume)`.
5. `recommended` is `true` when at least one skill matches and `match_score >= 0.25`.

Users without a resume (or without skills) get `recommended: false` and `match_score: 0` on every job.
