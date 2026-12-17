export const transitions = {
  Scheduled: ["Waiting", "Cancelled", "No show"],
  Waiting: ["In consultation", "Cancelled"],
  "In consultation": ["Completed"],
  Completed: [],
  Cancelled: [],
  "No show": [],
};
export const statuses = Object.keys(transitions);
export const queueActions = {
  Scheduled: "Check in",
  Waiting: "Start visit",
  "In consultation": "Complete",
};
export const reserved = (status) =>
  status !== "Cancelled" && status !== "No show";
