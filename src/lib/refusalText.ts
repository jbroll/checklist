const CANT_SAVE = "This folder can't be saved";
const NO_ACCESS = 'You no longer have access to that folder';

/** One wording per reason code, wherever a refusal, a dropped change or a set-aside row is shown. */
const REASONS: Record<string, string> = {
  parent_changed: 'Someone else moved it first',
  not_writer: "You can't change that folder",
  not_empty: 'It still has something in it',
  parent_gone: 'That folder was deleted',
  tree_cycle: 'It would end up inside itself',
  other_owner: 'It belongs to someone else',
  id_taken: CANT_SAVE,
  group_exists: CANT_SAVE,
  group_invalid: CANT_SAVE,
  unauthorized_group: NO_ACCESS,
  unknown_group: NO_ACCESS,
};

/** A code with no wording is shown as it is. */
export function refusalText(code: string): string {
  return REASONS[code] ?? code;
}
