/** Writes workflows/README.md and workflows/workflows.json (what the player page reads): every role, its jobs, and the GIFs that exist. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { JOBS, PEOPLE } from "./jobs.mjs";

const KINDS = [["chapter", "Chapter"], ["club", "Club"], ["team", "Team"]];
const dashed = (role) => role.replaceAll("_", "-");
const link = (role, task, kind, label) => {
  const file = `${dashed(role)}/${task}/${kind}.gif`;
  return existsSync(`workflows/${file}`) ? `[${label}](${file})` : null;
};

const LIST = "workflows/workflows.json";

/** @param recorded the steps of the GIFs just recorded, by file. The others keep the steps they had. */
export function writeIndex(recorded = {}) {
  const steps = { ...Object.fromEntries((existsSync(LIST) ? JSON.parse(readFileSync(LIST, "utf8")) : []).map((w) => [w.file, w.steps])), ...recorded };
  const list = Object.entries(PEOPLE).flatMap(([role, [, who]]) => JOBS.filter((job) => job.role === role).map((job) => {
    const file = `${dashed(role)}/${job.task}/${job.kind}.gif`;
    return { id: file.slice(0, -4).replaceAll("/", "-"), role: dashed(role), who, task: job.task, job: job.title, kind: job.kind, file, steps: steps[file] };
  })).filter((w) => w.steps && existsSync(`workflows/${w.file}`));
  // Chapter, club, team, without moving a job from its place.
  const place = (w) => list.findIndex((other) => other.role === w.role && other.task === w.task) * 3 + KINDS.findIndex(([kind]) => kind === w.kind);
  const sorted = list.map((w) => [place(w), w]).sort((x, y) => x[0] - y[0]).map(([, w]) => w);
  writeFileSync(LIST, `[\n${sorted.map((w) => JSON.stringify(w)).join(",\n")}\n]\n`);

  const rows = Object.entries(PEOPLE).flatMap(([role, [, title]]) => {
    const tasks = [...new Map(JOBS.filter((job) => job.role === role).map((job) => [job.task, job.title]))];
    const lines = tasks.map(([task, name]) => [name, KINDS.map(([kind, label]) => link(role, task, kind, label)).filter(Boolean).join(" · ")]).filter(([, links]) => links);
    return lines.length ? [`\n## ${title}\n\n| Job | Watch it |\n| --- | --- |`, ...lines.map(([name, links]) => `| ${name} | ${links} |`)] : [];
  });
  writeFileSync("workflows/README.md", `# What each person does, recorded

One short GIF for each job, by role: \`workflows/<role>/<task>/<kind of group>.gif\`. The coloured label says whose screen it is, and the caption says what they are doing. The groups and people are made up. This page is written by \`scripts/workflow-gifs/run-jobs.mjs\`.

**[Open the player](https://ajaypc.github.io/Project-Snow/)** to go slower, faster or one step at a time. It is \`index.html\` in this folder. To use it on your computer, run this and open http://localhost:4000:

\`\`\`
python3 -m http.server 4000 --directory workflows
\`\`\`
${rows.join("\n")}

## Check or record them again

This needs a local copy on port 3000 (see the \`run-locally\` skill) and Google Chrome.

\`\`\`
node scripts/workflow-gifs/run-jobs.mjs --check               # do every job, record nothing
node scripts/workflow-gifs/run-jobs.mjs                       # do and record every job
node scripts/workflow-gifs/run-jobs.mjs treasurer see-dues    # only jobs with these words in their folder
\`\`\`

A job fails when the app refuses a request, a page crashes, or the result never shows. A picture of the screen is saved in \`test-results/\`. Use \`BROWSER_WORKERS=1\` on a slow computer. Each job makes its own group and logins and deletes them after, and the scripts only run against this computer.

After recording, commit, then run \`bash scripts/workflow-gifs/publish-player.sh <remote>\` to update the public player.

The steps are in \`scripts/workflow-gifs/jobs.mjs\`. The longer ones, with several people, are in \`workflows.mjs\`.
`);
}
