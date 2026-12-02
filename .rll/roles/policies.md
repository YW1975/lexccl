# Shared gate policy

Loaded on demand. One definition per rule.

## decision-ledger — User decisions

Read relevant decisions in `.dual-agent/context.md`. Respect recorded user authorization and constraints. Read relevant decisions when resolving a conflict. Absence of a recorded decision does not authorize unrelated changes.


## §138 Documentation accuracy

Update documented behavior when the implementation changes. Verify an uncertain claim against its actual implementation.


## §139 Release verification

Before release, exercise changed enforcement paths against a fixture project, including relevant rejected inputs.


## §140 Evidence reports

Optional reports summarize existing evidence. A report is not a substitute for the underlying execution.


## §143 Compatibility

Describe externally visible behavior and compatibility changes when preparing a release.


## §154 Visible blockers

Explain the concrete reason work is blocked to the user. Send external notifications only when authorized.


## §187 Test tools

Prefer an existing applicable terminal or browser harness. Choose tools that actually verify the requested behavior.


## §207 Task scope

Declare the actual task type. Research, review, documentation and process work do not imply a code-testing ceremony.


## §212 Scope and mode

The user chooses scope and mode. Preserve an existing choice; clarify a material scope change rather than silently widening the task.


## §213 Diagnostics

Gate and tool diagnostics come in three levels: `block`, `warn`, `info`. Handle all of them
through the one shared procedure in the `diagnostic-triage` skill rather than per-rule
improvisation; a rule's own message states the finding only.

A warning is addressed to your judgement: decide from the actual situation, context and
necessity whether it applies, then act on it or say briefly why not. It is neither a gate to
clear before continuing nor noise to skip — a warning nobody answers is the same as none.


## §214 Channel credentials

Store an outbound/inbound channel's login details in a profile this project
owns, isolated from other consumers of the same CLI. A shared default config is
usually a singleton whose init replaces rather than appends, so another
session's setup silently removes these credentials and restoring them removes
that session's. Verify the isolation holds rather than assuming it, and verify
both directions use the isolated store: fixing one leaves the other on the
shared config, which presents as a channel fault. A read that failed is not
"nothing arrived" — check the status the call reports, not the count it prints.


## §215 Avoidable waste

A step is waste when no outcome it can produce would change what happens next.
The discriminator is not cost: an expensive step that can come back red and
redirect the work is worth it, and a cheap step that cannot is not. Ask what
each possible result would change; if every branch leads to the same next
action, the step is ceremony regardless of how little it costs. The clearest
case is a repository's whole test suite triggered by a file no test reads — a
design note or blueprint, where no assertion can depend on its content, so the
run is certain cost against zero information.

The discriminator is whether anything actually reads the file, not whether it is
prose. A skill, a policy or a persona is prose whose content does change
behaviour, and tests do read it: editing one line of such a file can turn a
suite red. Triggering tests on those is informative, so the same rule that
spares a blueprint must not spare them.

Waste is rarely only waste. A step that charges a toll for an action teaches
people to avoid the action, so a suite triggered by documentation edits does not
merely cost minutes; it makes documentation go stale. Weigh that second effect,
because it usually exceeds the direct cost.

The inverse error costs more and looks identical from inside. Removing a step
because it is slow, or because it has never failed, destroys protection when
that step could have failed informatively; "it always passes" is also what a
working guard looks like. Before dropping one, break the thing it protects and
confirm it stays green — a guard that cannot be made to fail was already
ceremony, and one that turns red was load-bearing. Not-yet-exercised is not the
same as cannot-fail.


## §78 Failed execution

Preserve failed command outcomes and address their cause. A retry must not erase the original failure evidence.

