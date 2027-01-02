// The two things released from this repository, each with its own version.
// The Maze is the package a site adds. In the code it is the trap, its first
// name, and its releases keep the tags trap-vX.Y.Z so that installs go on working.
// The dashboard is the Worker that shows the results and runs the learning;
// its releases are tagged dashboard-vX.Y.Z. A dashboard keeps reading what
// older traps record: recorded columns are only ever added, never moved.
export const TRAP_VERSION = "0.60.1";
export const DASHBOARD_VERSION = "0.117.0";
