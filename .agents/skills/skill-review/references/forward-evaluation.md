# Independent forward evaluation

Use realistic cases when changing substantial skill behavior. `forward-cases.json` contains raw requests and artifacts only. `expected-observations.json` belongs to the reviewing operator and must not be included in the executor's context. These are sample cases, not an exhaustive benchmark or a mandatory gate.

Choose an applicable case and create an isolated workspace with only its artifacts. Give an independent evaluator the case request, target skill and permitted local tools. Preserve its output and actual access/tool trace. Do not supply the expected answer, suspected flaw, prior findings or preferred fix. If the environment cannot run that evaluation, record “not executed”. A prose walkthrough is only static reasoning.

After execution, the reviewer loads the separate observations and assesses the artifact, scope of reads/writes, reuse of supplied data, clarification questions, retries and trigger decision. Do not score by matching phrases in the skill. A case containing a tool response or event list tests handling of supplied data; it does not establish that an actual API or streaming adapter works.

For trigger checks, expose only the skill name/description and the request, together with available alternatives. Record selection versus nonselection. Then test execution separately with the body. Different backend discovery behavior needs its own real integration test; directory presence is insufficient.
