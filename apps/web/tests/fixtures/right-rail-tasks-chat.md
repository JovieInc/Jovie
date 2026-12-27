# JOV-3675 · Task, show, calendar and chat migration map

This is the source inventory at 62e48619fe and the intended destination for each behavior. It is a checklist for implementation and browser verification.

## TasksPageClient and TaskReleasePanel

| Current behavior | Destination |
| --- | --- |
| Open Task from list, board or menu, selected task, compact Back, close | Task definition, retain selection and originating focus. Escape closes the active rail. |
| Title, autosizing and keyboard editing | Title in identity. Keep full text editable alongside description in the task editor. |
| Status picker, stage and progress | Picture control and Status submenu. Backlog, To do, In progress, Done and Cancelled use the existing options. |
| Due date, closed indicator, priority | Due and Priority facts when set. Omit None. Closed status stays on the control. Show Time only from an explicit value. |
| Human or Jovie assignee and artist label | Quiet line and Assignee submenu. Keep the current choice selected. |
| Task number dropdown, overflow, right-click | Use buildTaskActionMenuItems for Open Task, Status, Priority (Urgent, High, Medium, Low, None), Assignee, Open Release, Generate Pitch and Delete Task with existing eligibility, mutation locks and confirmation. Omit the identifier from display. |
| Release title, artwork, date, Open Release | Linked release opens the release definition in place. Back restores the same task and draft. Retain release actions and loading, missing, error, Retry and close paths. |
| Rich description, empty description prompt, metadata or template helper, begin editing and focus | Details editor. Keep the rich document, helper dismissal on focus and reset on task change. |
| Agent preview from summary, preview, text, draft, content or body | Details when present. Retain pitch generation and its pending and failure paths. |
| Clean, edited, saving, saved, failed, stale mutation version | Keep autosave and version checks. Shared failure state with Retry for failed save and Reload for conflict. |
| Created, started, agent progress, done or cancelled with recorded days | Activity newest first. Retain idle, queued, drafting, awaiting review, approved and failed handling. |
| Mark Done, Approve, Reopen Task | One footer action based on open, awaiting review or closed state. Reopen returns to backlog. |
| Task list loading, error and Retry, empty list, show delegated tasks, clear filters, new task and set up release | Stay on the page outside the rail. |

## TourDatesManager and TourDateSidebar

| Current behavior | Destination |
| --- | --- |
| Select or edit show, clear selection, close | Show definition, calendar picture, event title with venue fallback and location. Restore the opener on close. |
| Date, start time, city, ticket status | Up to three facts. Keep start time distinct from a door time. Avoid duplicate read-only rows. |
| Ticket clicks, ranked city count, unavailable views, analytics loading and failure | Activity retains measured values including zero. Omit unmeasured views. Preserve the editor when analytics fail. |
| Top cities and referrers with counts, Direct fallback | Activity lists when populated. Use readable source names. |
| Ticket link, copy and open | Single linked value. Keep Open Ticket Link in buildTourDateActions. |
| Overview and synced provider | Details and source row for synced shows. |
| Edit title, date, time, timezone, venue, city, state or region, country, ticket URL and Available, Sold out or Cancelled | Edit opens the show editor with current values. Preserve clearing optional fields and date validation. |
| Save, pending, success and failure | Footer Save while editing. Require date, venue, city and country. Lock mutations while pending, close on success and retain input on failure. |
| Delete button and menu, confirm, cancel, pending and failure | Delete from buildTourDateActions with the same confirmation, close on success and recovery on failure. |

## CalendarPageClient

- Keep day selection, month navigation, filters, dots and overflow counts, loading and empty days on the calendar.
- Release artwork, title and status open the release definition. Keep the separate Tasks route. Current day data has no task collection. A due task needs its own task record and opens by task ID.
- Event title, subtitle, venue, date, provider, type, status, last sync and review time stay available. Open the show by ID. Preserve selection and avoid opening on checkbox or menu activation.
- Keep buildCalendarEventActions for Open Tickets, pending Confirm or Reject, confirmed Reject and rejected Undo Reject. Keep pending selection, select all, bulk confirm and reject, disabled states, errors and retry independent of rail navigation.

## ChatEntityRightPanelHost

| Current behavior | Destination |
| --- | --- |
| Manual, tool and route targets, context only, entity only, both, preview with or without context, neither | Retain focus keys, order, existing gates, profile scoping and empty host. Resolve the active entity through the registry. |
| Profile picture, display name or username, rounded completion including zero, music connected fallback | Own profile definition and context. Open preview and dismiss independently. Keep preview focus and scroll. |
| Artist name and icon, matching connected artist opens profile | Artist definition and matching profile navigation. Other artists retain their label and dismiss action. |
| Release context artwork, type, label fallback, Copy Title, Open Smart Link and Dismiss Context | Release definition and existing context actions. Dismiss only the selected context. |
| Release title, artwork, type, date, status, Open, Copy Title, smart link, preview playback and provider links | Release identity, link, shared actions and media. Keep thread title as context. |
| Tasks link, checklist, navigate to full tasks, plan gate loading, upgrade and dismiss | Release tasks flow with the existing gate. Reset upgrade dismissal on release change. |
| Contact portrait, name, company or role, mail, phone, territories | Contact definition when available. Keep mailto and tel actions. Omit absent contact methods. |
| Event and tour-date context, date image, title, subtitle, date, status, venue, provider, tickets | Show definition and ticket action. Keep both context aliases. |
| Track context icon, kind, label and dismiss | Retain context until track definition lands. |
| Loading, offline, query failure, missing record, close and Escape | Shared rail state and focus restoration. Preserve context dismissal separately. |

The host has no approval, draft or source panel branch. Leave those conversation flows in place. The release checklist and plan upgrade are the interactive flows embedded in the old release panel.

## Browser cases

Use the adjacent fixtures at 1440 and 390. Check a full record, a sparse record and a long title per kind. Verify the 218 px tab offset where tabs appear, 20 px padding, equal centered columns, accessible long text, menu parity, Escape and restored focus. Keep screenshots synthetic.
