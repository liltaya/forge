# Security

FORGE is a simulation for one person on one machine. It has no accounts, and it must
not be connected to real equipment or exposed to a network.

## What protects it

- `forge serve` refuses to bind to anything but a loopback address.
- Every API route and the WebSocket reject clients that are not loopback, `Host`
  headers that are not local, and cross-origin requests. The last two stop a web page
  in your browser from driving the simulation.
- All input passes through typed models with ranges, and the engine checks its
  parameters again.
- Work is bounded: eight stream clients, four queued frames each, one experiment at a
  time of at most four simulated hours, a limited number of faults, and an automatic
  pause when nobody is watching.
- SQL is built by SQLAlchemy with bound values.
- Pages are served with a content security policy that allows no external scripts.

## What does not

- Anyone with an account on the same machine can use the API.
- Snapshots are raw memory of the engine. They are only read from the local database,
  never accepted through the API. Do not open a database file from someone else.
- Dependencies are not audited automatically yet. That is planned for M31, together
  with a full threat model.

## Reporting

Open an issue. If the problem should not be public, write to the address on my GitHub
profile instead.
