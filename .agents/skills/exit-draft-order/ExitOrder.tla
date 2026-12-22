----------------------------- MODULE ExitOrder -----------------------------
CONSTANT Fault
VARIABLES stage, pass, disk, backup, draft, writes, edit, slot
vars == <<stage, pass, disk, backup, draft, writes, edit, slot>>

Init ==
  /\ stage = "start" /\ pass = "load" /\ disk = "AC"
  /\ backup = "none" /\ draft = TRUE /\ writes = "zero"
  /\ edit = "none" /\ slot = "none"

Prepare ==
  /\ stage = "start"
  /\ stage' = "prepare" /\ backup' = "prepared"
  /\ UNCHANGED <<pass,disk,draft,writes,edit,slot>>

Race ==
  /\ stage = "prepare" /\ pass = "load" /\ edit = "none"
  /\ slot' = "beforeProcess"
  /\ \/ /\ edit' = "new" /\ disk' = "XC"
     \/ /\ edit' = "other" /\ disk' = "AZ"
  /\ UNCHANGED <<stage,pass,backup,draft,writes>>

Process ==
  /\ stage = "prepare" /\ pass = "load" /\ edit = "none"
  /\ stage' = "applyOver" /\ disk' = "BC"
  /\ writes' = IF Fault = "twice" THEN "two" ELSE "one"
  /\ UNCHANGED <<pass,backup,draft,edit,slot>>

Conflict ==
  /\ stage = "prepare" /\ pass = "load" /\ slot = "beforeProcess"
  /\ stage' = "conflict"
  /\ disk' = IF Fault = "overwrite" /\ edit = "new" THEN "BC" ELSE disk
  /\ writes' = IF Fault = "overwrite" /\ edit = "new" THEN "one" ELSE "zero"
  /\ UNCHANGED <<pass,backup,draft,edit,slot>>

Mark ==
  /\ stage = "applyOver" /\ pass = "load"
  /\ stage' = "markApplied" /\ backup' = "applied"
  /\ UNCHANGED <<pass,disk,draft,writes,edit,slot>>

Remove ==
  /\ stage = "markApplied" /\ pass = "load"
  /\ stage' = "finish" /\ draft' = (Fault = "retain")
  /\ UNCHANGED <<pass,disk,backup,writes,edit,slot>>

Restart ==
  /\ pass = "load" /\ stage # "start"
  /\ (slot # "beforeProcess" \/ stage = "conflict")
  /\ pass' = "first"
  /\ UNCHANGED <<stage,disk,backup,draft,writes,edit,slot>>

Waiting == pass \in {"first","second"}

HandEdit ==
  /\ Waiting /\ edit = "none"
  /\ slot' = pass
  /\ \/ /\ edit' = "new" /\ disk' = "XC"
     \/ /\ edit' = "other" /\ disk' = IF disk = "AC" THEN "AZ" ELSE "BZ"
     \/ /\ disk = "BC" /\ edit' = "restore" /\ disk' = "AC"
  /\ UNCHANGED <<stage,pass,backup,draft,writes>>

Reapply == Fault = "replay" /\ backup = "prepared" /\ edit = "restore"
Resume ==
  /\ Waiting
  /\ pass' = IF pass = "first" THEN "second" ELSE "done"
  /\ writes' = IF Reapply THEN "two" ELSE writes
  /\ disk' = IF Reapply THEN "BC" ELSE disk
  /\ draft' = IF Fault = "drop" /\ backup = "prepared" /\ writes = "zero" THEN FALSE ELSE draft
  /\ UNCHANGED <<stage,backup,edit,slot>>

Finish == pass = "done" /\ UNCHANGED vars
Next == Prepare \/ Race \/ Process \/ Conflict \/ Mark \/ Remove
        \/ Restart \/ HandEdit \/ Resume \/ Finish

Once == writes # "two"
Preserve ==
  /\ (edit # "new" \/ disk = "XC")
  /\ (edit # "restore" \/ disk = "AC")
  /\ (edit # "other" \/ disk = IF writes = "zero" THEN "AZ" ELSE "BZ")
Recover == stage = "start" \/ stage = "finish" \/
           (draft /\ backup = IF stage = "markApplied" THEN "applied" ELSE "prepared")
Complete == stage # "finish" \/ (~draft /\ backup = "applied" /\ writes = "one")
=============================================================================
