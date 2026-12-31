import { ghHost } from "../../shared/bridge-contract.ts";

export interface PullRequestPlace {
  host: string;
  owner: string;
  repo: string;
  number: number;
}

export const viewFields =
  "number,url,state,isDraft,baseRefName,headRefName,headRefOid,headRepository,headRepositoryOwner,isCrossRepository,mergeable,mergeStateStatus,reviewDecision,reviews,statusCheckRollup";
export const viewProjection =
  "{number,url,state,isDraft,baseRefName,headRefName,headRefOid,headOwner:.headRepositoryOwner.login,headRepo:.headRepository.name,isCrossRepository,mergeable,mergeStateStatus,reviewDecision,reviews:[.reviews[]?|{state,commit:.commit.oid,login:.author.login,association:.authorAssociation,at:.submittedAt}],checks:[.statusCheckRollup[]?|{name,workflow:.workflowName,status,conclusion,context,state,url:(.detailsUrl//.targetUrl),startedAt}]}";
export const threadsQuery =
  "query($owner:String!,$repo:String!,$head:String!,$number:Int!,$detail:Boolean!){viewer{login}repository(owner:$owner,name:$repo){pullRequests(headRefName:$head,first:100,orderBy:{field:CREATED_AT,direction:DESC}){nodes{number state authorAssociation author{login}isCrossRepository}}pullRequest(number:$number){reviewThreads(first:100)@include(if:$detail){totalCount nodes{isResolved}}}}}";
export const runEventsQuery =
  "query($owner:String!,$repo:String!,$oid:GitObjectID!){repository(owner:$owner,name:$repo){object(oid:$oid){...on Commit{checkSuites(first:100){nodes{workflowRun{databaseId event}}}}}}}";

const ownerPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/;
const repoPattern = /^[A-Za-z0-9._-]{1,100}$/;
const numberPattern = /^[1-9][0-9]{0,9}$/;
const addressPattern =
  /^\/([A-Za-z0-9][A-Za-z0-9_-]{0,38})\/([A-Za-z0-9._-]{1,100})\/pull\/([1-9][0-9]{0,9})$/;

export function isCheckedPlace({ host, owner, repo, number }: PullRequestPlace): boolean {
  return (
    ghHost.test(host) &&
    !host.includes(":") &&
    ownerPattern.test(owner) &&
    repoPattern.test(repo) &&
    repo !== "." &&
    repo !== ".." &&
    Number.isSafeInteger(number) &&
    numberPattern.test(String(number))
  );
}

export function viewArguments(number?: number): string[] {
  const selector = number === undefined ? [] : [String(number)];
  return ["pr", "view", ...selector, "--json", viewFields, "--jq", viewProjection];
}

export function threadsArguments(
  { host, owner, repo, number }: PullRequestPlace,
  head: string,
  detail: boolean,
): string[] {
  return [
    "api",
    "graphql",
    "--hostname",
    host,
    "-f",
    `owner=${owner}`,
    "-f",
    `repo=${repo}`,
    "-f",
    `head=${head}`,
    "-F",
    `number=${String(number)}`,
    "-F",
    `detail=${String(detail)}`,
    "-f",
    `query=${threadsQuery}`,
  ];
}

export function runEventsArguments({ host, owner, repo }: PullRequestPlace, oid: string): string[] {
  return [
    "api",
    "graphql",
    "--hostname",
    host,
    "-f",
    `owner=${owner}`,
    "-f",
    `repo=${repo}`,
    "-f",
    `oid=${oid}`,
    "-f",
    `query=${runEventsQuery}`,
  ];
}

export function logArguments({ host, owner, repo }: PullRequestPlace, job: string): string[] {
  return ["api", "--hostname", host, `repos/${owner}/${repo}/actions/jobs/${job}/logs`];
}

export function placeOf(url: string): PullRequestPlace | null {
  const parsed = URL.parse(url);
  if (parsed?.href !== url || url.includes("?") || url.includes("#")) return null;
  if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "") return null;
  if (parsed.port !== "" || parsed.search !== "" || parsed.hash !== "") return null;
  const [, owner = "", repo = "", number = ""] = addressPattern.exec(parsed.pathname) ?? [];
  const place = { host: parsed.hostname, owner, repo, number: Number(number) };
  return isCheckedPlace(place) ? place : null;
}
