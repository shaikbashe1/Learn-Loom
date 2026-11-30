# Firestore schema

Field names are snake_case in existing collections. Fields listed are those seen in the code, not a validation of live data.

## Identity

| Collection | Key fields | Access |
|---|---|---|
| `profiles/{uid}` | id, email, full_name, role, organization_id, is_suspended, credits, streak_days, onboarding and career fields | Self; own-college staff; super admin |
| `public_profiles/{uid}` | full_name, username, avatar_url, role, bio, links, credits, streak_days | Public get; signed-in list; self write (no college) |
| `organizations/{orgId}` | name, slug, status, created_at | Members read; college admin edits details |

Protected profile fields: role, organization_id, is_suspended, credits, streak_days, courses_completed, certificates_earned, roll_number, department_id, batch_id, section, assigned_class_ids.

College members also have college_name, roll_number, branch, year, section. Faculty have assigned_classes [{branch, year, section}], set only by the server.

## Tenant subcollections

`organizations/{orgId}/roll_numbers/{roll}` (uid, organizationId, createdAt): server only. `/audit_logs` is written by the member service. Audit entries are (actorId, organizationId, action, resource, timestamp).

Rules but no UI yet: `organizations/{orgId}/departments`, `/batches`, `/classes`.

## Shared catalogue (super-admin write)

`courses` → `course_modules` → (`quizzes` → `quiz_questions`), `coding_questions`, `assignments`, `grand_test_questions`.
`coding_problems`, `problem_testcases`, `dart_questions`, `contests`, `contest_problems`, `daily_challenges`, `badges`, `coding_badges`, `roadmaps`, `roadmap_topics`, `roadmap_templates`, `roadmap_template_nodes`, `mls_tracks`, `mls_modules`, `mls_materials`, `mls_practice`, `subscription_plans`, `reward_configurations`, `ai_mentor_settings`, `piston_config`, `leaderboard_view`.

## Learner records (owner = `user_id`)

`user_course_enrollments`, `user_module_progress`, `mls_user_progress`, `mls_bookmarks`, `quiz_attempts`, `assessment_attempts`, `assignment_submissions`, `coding_submissions`, `certificates`, `contest_participants`, `activity_logs`, `user_activity_logs`, `notifications`, `user_roadmaps` → `roadmap_stages` (roadmap_id) → `roadmap_items` (stage_id), `mentor_conversations` → `mentor_messages` (conversation_id).

Server-managed, owner read only: `subscriptions`, `user_subscriptions`, `payment_orders`, `rate_limits`, `submissions`, `user_badges`, `coding_user_badges`, `coding_progress`, `coding_statistics`, `coding_streaks`.

## Social

`forum_posts`, `forum_replies`, `forum_post_votes`, `forum_reply_votes`, `user_followers` (follower_id, following_id), `conversations`, `conversation_participants`, `messages` (conversation_id, sender_id).

## Referenced but unclear

`users` and `enrollments` are read by admin reports but nothing writes them; they likely should be `profiles` and `user_course_enrollments`.

## Question bank

| Collection | Fields | Access |
|---|---|---|
| `exams/{examId}` | name, subjects: [{name, topics[]}] | Signed-in read; super admin write |
| `questions/{hash}` | questionId, exam, subject, topic, subtopic, course, difficulty, type, question, options, marks, negativeMarks, source, year, tags, organizationId (null), isGlobal, createdBy, createdAt, updatedAt | College staff read; super admin write |
| `question_keys/{hash}` | answer (option indexes or the number), explanation | Super admin only |
| `organizations/{orgId}/questions`, `/question_keys` | same shapes | College admin; faculty read questions only |
| `audit_logs/{id}` | platform actions | Super admin |

## Assessments (server only)

Platform assessments are top-level; college ones are under `organizations/{orgId}/`. Attempts and responses are stored under the **student's** college (top-level for learners without one).

| Collection | Fields |
|---|---|
| `assessments/{id}` | title, description, exam, subject, topics, difficulty, questionCount, durationMinutes, marks, negativeMarks, randomize, showAnswers, maxAttempts, startsAt, endsAt, orgIds, audience, status, pool [{id, org}], createdBy |
| `attempts/{assessmentId_uid_n}` | userId, userName, userEmail, organizationId, assessmentId, assessmentOrg, status, startedAt, deadline, submittedAt, questions (with keys), responses, result |
| `attempt_counters/{assessmentId_uid}` | count |
| `question_responses/{attemptId_questionId}` | userId, assessmentId, attemptId, questionId, subject, topic, difficulty, selectedAnswer, correctAnswer, isCorrect, timeTaken, attemptedAt |

| `student_stats/{uid}` | userId, organizationId, attempted, correct, assessments, timeMs, topics [subject, topic, attempted, correct, difficulties, recent, assessments, lastPracticed], history (30), activity (400) |

Times are milliseconds since 1970.

## Coding

| Collection | Fields | Access |
|---|---|---|
| `coding_problems/{id}` | title, slug, description, input_format, output_format, examples, difficulty (Easy/Medium/Hard = Beginner/Intermediate/Advanced), topic, company_tags, constraints, time_limit_ms | Signed-in read; super admin write |
| `coding_problem_tests/{id}` | tests [{input, expected, hidden}] | Super admin only |
| `coding_submissions/{id}` | user_id, organizationId, problem_id, language, source_code, verdict, testCasesPassed, totalTestCases, executionTime, judged, submittedAt, created_at | Owner read; server write |
| `coding_limits/{uid}` | at | Server only |

## Planned (Phase 10 onward, not implemented)

| Collection | Purpose |
|---|---|
| `organizations/{orgId}/aggregates` | College dashboard metrics |
| `companies` | Preparation paths |
