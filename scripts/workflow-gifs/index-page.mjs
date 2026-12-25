/** Writes workflows/README.md: every role, its jobs, and the GIFs that exist. */
import { existsSync, writeFileSync } from "node:fs";
import { JOBS, PEOPLE } from "./jobs.mjs";

const KINDS = [["chapter", "Chapter"], ["club", "Club"], ["team", "Team"]];
const dashed = (role) => role.replaceAll("_", "-");
const link = (role, task, kind, label) => {
  const file = `${dashed(role)}/${task}/${kind}.gif`;
  return existsSync(`workflows/${file}`) ? `[${label}](${file})` : null;
};

export function writeIndex() {
  const rows = Object.entries(PEOPLE).flatMap(([role, [, title]]) => {
    const tasks = [...new Map(JOBS.filter((job) => job.role === role).map((job) => [job.task, job.title]))];
    const lines = tasks.map(([task, name]) => [name, KINDS.map(([kind, label]) => link(role, task, kind, label)).filter(Boolean).join(" · ")]).filter(([, links]) => links);
    return lines.length ? [`\n## ${title}\n\n| Job | Watch it |\n| --- | --- |`, ...lines.map(([name, links]) => `| ${name} | ${links} |`)] : [];
  });
  writeFileSync("workflows/README.md", `# What each person does, recorded

One short GIF for each job, by role: \`workflows/<role>/<task>/<kind of group>.gif\`. The coloured label says whose screen it is, and the caption says what they are doing. The groups and people are made up. This page is written by \`scripts/workflow-gifs/run-jobs.mjs\`.
${rows.join("\n")}

## Check or record them again

This needs a local copy on port 3000 (see the \`run-locally\` skill) and Google Chrome.

\`\`\`
node scripts/workflow-gifs/run-jobs.mjs --check               # do every job, record nothing
node scripts/workflow-gifs/run-jobs.mjs                       # do and record every job
node scripts/workflow-gifs/run-jobs.mjs treasurer see-dues    # only jobs with these words in their folder
\`\`\`

A job fails when the app refuses a request, a page crashes, or the result never shows. A picture of the screen is saved in \`test-results/\`. Use \`BROWSER_WORKERS=1\` on a slow computer. Each job makes its own group and logins and deletes them after, and the scripts only run against this computer.

The steps are in \`scripts/workflow-gifs/jobs.mjs\`. The longer ones, with several people, are in \`workflows.mjs\`.
`);
}
