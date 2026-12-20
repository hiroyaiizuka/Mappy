------------------------------- MODULE Save -------------------------------
CONSTANT CheckSource
VARIABLES op, phase, disk, before, history, external
vars == <<op, phase, disk, before, history, external>>

Init == /\ op = "applyOver" /\ phase = "readCurrent"
        /\ disk = "A" /\ before = "A" /\ history = FALSE /\ external = FALSE

ExternalWrite == /\ ~external /\ external' = TRUE /\ disk' = "X"
                 /\ UNCHANGED <<op, phase, before, history>>

ReadCurrent == /\ phase = "readCurrent"
               /\ before' = disk
               /\ phase' = "carryOrObserve"
               /\ UNCHANGED <<op, disk, history, external>>

NextOp == IF op = "applyOver" THEN "navigateHistory" ELSE "done"
Advance == /\ op' = NextOp
           /\ phase' = IF NextOp = "done" THEN "done" ELSE "readCurrent"

CarryOrObserve ==
    /\ phase = "carryOrObserve"
    /\ IF (IF op = "applyOver" THEN before = "A" ELSE history /\ before = "B")
       THEN /\ phase' = "Vault.process" /\ UNCHANGED <<op, history>>
       ELSE /\ Advance /\ history' = FALSE
    /\ UNCHANGED <<disk, before, external>>

WriteSafely ==
    /\ phase = "Vault.process"
    /\ IF CheckSource /\ disk # before
       THEN /\ Advance /\ history' = FALSE /\ UNCHANGED disk
       ELSE /\ disk' = IF op = "applyOver" THEN "B" ELSE "A"
            /\ phase' = "saved" /\ UNCHANGED <<op, history>>
    /\ UNCHANGED <<before, external>>

Saved == /\ phase = "saved" /\ Advance
         /\ history' = (op = "applyOver")
         /\ UNCHANGED <<disk, before, external>>

Next == ExternalWrite \/ ReadCurrent \/ CarryOrObserve \/ WriteSafely \/ Saved
        \/ (op = "done" /\ UNCHANGED vars)

PreserveExternal == external => disk = "X"
RoundTrip == ~external =>
    /\ (op = "navigateHistory" /\ phase = "readCurrent") => (disk = "B" /\ history)
    /\ (op = "done") => (disk = "A" /\ ~history)
=============================================================================
