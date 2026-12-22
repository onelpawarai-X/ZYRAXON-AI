// Copyright (c) 2026 onelpawarai. All rights reserved.

import { onMount, type ComponentProps, splitProps } from "solid-js"
import { LEGACY_ICONS } from "../../components/icon"

const icons = {
  edit: {
    viewBox: "0 0 16 16",
    body: `<path d="M13.5555 8.21534V13.5556H2.44434L2.44434 2.4445H7.78462M6.88878 9.11119C6.88878 9.11119 8.96327 9.0367 9.69678 8.3032L14.0301 3.96986C14.5824 3.4176 14.5824 2.52213 14.0301 1.96986C13.4778 1.4176 12.5824 1.4176 12.0301 1.96986L7.69678 6.3032C7.00513 6.99484 6.88878 9.11119 6.88878 9.11119Z" stroke="currentColor"/>`,
  },
  "folder-add-left": {
    viewBox: "0 0 16 16",
    body: `<path d="M7.5 13.3333H1.5V2H6.83333L8.83333 4H14.8333V6M10.1667 11.3333H15.5M12.8333 8.66667V14" stroke="currentColor" stroke-miterlimit="10" stroke-linecap="square"/>`,
  },
  folder: {
    viewBox: "0 0 16 16",
    body: `<path d="M2.545 3.364V12.636H13.455V5H8.545L6.909 3.364H2.545Z" stroke="currentColor" stroke-miterlimit="10" stroke-linecap="square"/>`,
  },
  branch: {
    viewBox: "0 0 16 16",
    body: `<path d="M5.118 5.686V10.314M5.118 5.686C5.97 5.686 6.661 4.995 6.661 4.143C6.661 3.291 5.97 2.6 5.118 2.6C4.266 2.6 3.575 3.291 3.575 4.143C3.575 4.995 4.266 5.686 5.118 5.686ZM5.118 10.314C4.266 10.314 3.575 11.005 3.575 11.857C3.575 12.709 4.266 13.4 5.118 13.4C5.97 13.4 6.661 12.709 6.661 11.857M5.118 10.314C5.97 10.314 6.661 11.005 6.661 11.857M10.882 5.686C11.734 5.686 12.425 4.995 12.425 4.143C12.425 3.291 11.734 2.6 10.882 2.6C10.03 2.6 9.339 3.291 9.339 4.143C9.339 4.995 10.03 5.686 10.882 5.686ZM10.882 5.686V9.457C10.882 10.783 9.807 11.857 8.482 11.857H6.661" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  "grid-plus": {
    viewBox: "0 0 16 16",
    body: `<path d="M13.9948 11.668H9.32812M11.6641 9.33203V13.9987M6.66667 9.33203V13.9987H2V9.33203H6.66667ZM6.66667 2V6.66667H2V2H6.66667ZM13.9948 2V6.66667H9.32812V2H13.9948Z" stroke="currentColor" stroke-miterlimit="10" stroke-linecap="square"/>`,
  },
  help: {
    viewBox: "0 0 16 16",
    body: `<path d="M6.33345 6.33349V5.00015H9.66679V7.00015L8.00015 8.00015V9.66679M8.27485 11.6819H7.71897M14.4446 8.00011C14.4446 11.5593 11.5593 14.4446 8.00011 14.4446C4.44094 14.4446 1.55566 11.5593 1.55566 8.00011C1.55566 4.44094 4.44094 1.55566 8.00011 1.55566C11.5593 1.55566 14.4446 4.44094 14.4446 8.00011Z" stroke="currentColor" stroke-linecap="square"/>`,
  },
  "sidebar-right": {
    viewBox: "0 0 20 20",
    body: `<path d="M2.91536 2.91406H2.36536V2.36406H2.91536V2.91406ZM2.91536 17.0807V17.6307H2.36536V17.0807H2.91536ZM17.082 17.0807H17.632V17.6307H17.082V17.0807ZM17.082 2.91406V2.36406H17.632V2.91406H17.082ZM6.9987 2.91406H6.4487V2.36406H6.9987V2.91406ZM6.9987 17.0807V17.6307H6.4487V17.0807H6.9987ZM2.91536 2.91406H3.46536V17.0807H2.91536H2.36536V2.91406H2.91536ZM2.91536 17.0807V16.5307H17.082V17.0807V17.6307H2.91536V17.0807ZM17.082 17.0807H16.532V2.91406H17.082H17.632V17.0807H17.082ZM17.082 2.91406V3.46406H2.91536V2.91406V2.36406H17.082V2.91406ZM6.9987 2.91406H7.5487V17.0807H6.9987H6.4487V2.91406H6.9987ZM17.082 17.0807L17.082 17.6307L6.9987 17.6307V17.0807V16.5307L17.082 16.5307L17.082 17.0807ZM6.9987 2.91406V2.36406H17.082V2.91406V3.46406H6.9987V2.91406Z" fill="currentColor"/>`,
  },
  status: {
    viewBox: "0 0 20 20",
    body: `<path d="M2 10V18H18V10M2 10V2H18V10M2 10H18M5 6H9M5 14H9" stroke="currentColor"/>`,
  },
  "status-active": {
    viewBox: "0 0 20 20",
    body: `<path d="M18 2H2V10H18V2Z" fill="currentColor" fill-opacity="0.1"/><path d="M2 18H18V10H2V18Z" fill="currentColor" fill-opacity="0.1"/><path d="M2 10V18H18V10M2 10V2H18V10M2 10H18M5 6H9M5 14H9" stroke="currentColor"/>`,
  },
  "magnifying-glass": {
    viewBox: "0 0 16 16",
    body: `<path d="M14 14L10.3454 10.3454M6.88889 11.7778C9.58889 11.7778 11.7778 9.58889 11.7778 6.88889C11.7778 4.18889 9.58889 2 6.88889 2C4.18889 2 2 4.18889 2 6.88889C2 9.58889 4.18889 11.7778 6.88889 11.7778Z" stroke="currentColor"/>`,
  },
  menu: {
    viewBox: "0 0 16 16",
    body: `<path d="M2 8H14M2 4.664H14M2 11.336H14" stroke="currentColor"/>`,
  },
  plus: {
    viewBox: "0 0 16 16",
    body: `<path d="M8 2.88867V13.1109" stroke="currentColor" stroke-linejoin="round"/><path d="M2.88867 8H13.1109" stroke="currentColor" stroke-linejoin="round"/>`,
  },
  "settings-gear": {
    viewBox: "0 0 16 16",
    body: `<path d="M7.99998 1.3335L14 4.66683V11.3335L7.99998 14.6668L2 11.3335V4.66683L7.99998 1.3335Z" stroke="currentColor"/><path d="M9.99998 8.00016C9.99998 9.10476 9.10458 10.0002 7.99998 10.0002C6.89538 10.0002 5.99998 9.10476 5.99998 8.00016C5.99998 6.89556 6.89538 6.00016 7.99998 6.00016C9.10458 6.00016 9.99998 6.89556 9.99998 8.00016Z" stroke="currentColor"/>`,
  },
  "chevron-down": {
    viewBox: "0 0 16 16",
    body: `<path d="M5 6.5L8 9.5L11 6.5" stroke="currentColor"/>`,
  },
  collapse: {
    viewBox: "0 0 16 16",
    body: `<path d="M8 1V6M11 3L8 6L5 3" stroke="currentColor"/><path d="M8 15V10M11 13L8 10L5 13" stroke="currentColor"/><path d="M4 8H6" stroke="currentColor"/><path d="M7 8H9" stroke="currentColor"/><path d="M10 8H12" stroke="currentColor"/>`,
  },
  check: {
    viewBox: "0 0 16 16",
    body: `<path d="M3.53613 8.17857L6.39328 11.75L12.4647 4.25" stroke="currentColor"/>`,
  },
  monitor: {
    viewBox: "0 0 16 16",
    body: `<path d="M4.05559 9.38889H0.500007C0.500007 9.38889 0.500017 8.59298 0.500017 7.61112V2.27778C0.500017 1.29594 0.500102 0.5 0.500102 0.5H13.3889C13.3889 0.5 13.3889 1.29594 13.3889 2.27778V7.61112C13.3889 8.59298 13.3889 9.38889 13.3889 9.38889H9.83336M4.05559 9.38889V11.6111H6.94448H9.83336V9.38889M4.05559 9.38889H9.83336" transform="translate(1.05556 1.94444)" stroke="currentColor"/>`,
  },
  preview: {
    viewBox: "0 0 16 16",
    body: `<path d="M1.5 4.5C1.5 2.84315 2.84315 1.5 4.5 1.5H11.5C13.1569 1.5 14.5 2.84315 14.5 4.5V11.5C14.5 13.1569 13.1569 14.5 11.5 14.5H4.5C2.84315 14.5 1.5 13.1569 1.5 11.5V4.5Z" stroke="currentColor"/><path d="M6.5 6L10.5 8L6.5 10V6Z" fill="currentColor"/>`,
  },
  cursor: {
    viewBox: "0 0 16 16",
    body: `<path d="M3.5 2.5L12.5 7.2L8.6 8.6L7.2 12.5L3.5 2.5Z" stroke="currentColor" stroke-linejoin="round"/>`,
  },
  "window-attach": {
    viewBox: "0 0 16 16",
    body: `<path d="M1.5 2.5H9.5V8.5H1.5V2.5Z" stroke="currentColor"/><path d="M6.5 13.5H14.5V7.5H6.5V13.5Z" stroke="currentColor"/><path d="M4 6H7" stroke="currentColor" stroke-linecap="round"/>`,
  },
  back: {
    viewBox: "0 0 16 16",
    body: `<path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  forward: {
    viewBox: "0 0 16 16",
    body: `<path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  stop: {
    viewBox: "0 0 16 16",
    body: `<rect x="4" y="4" width="8" height="8" rx="1" stroke="currentColor"/>`,
  },
  lock: {
    viewBox: "0 0 16 16",
    body: `<rect x="3.25" y="6.75" width="9.5" height="6.5" rx="1.5" stroke="currentColor"/><path d="M5.25 6.75V5.25a2.75 2.75 0 0 1 5.5 0v1.5" stroke="currentColor"/>`,
  },
  unlock: {
    viewBox: "0 0 16 16",
    body: `<rect x="3.25" y="6.75" width="9.5" height="6.5" rx="1.5" stroke="currentColor"/><path d="M5.25 6.75V5.25a2.75 2.75 0 0 1 5.4-.75" stroke="currentColor"/>`,
  },
  "message-square": {
    viewBox: "0 0 16 16",
    body: `<path d="M2.75 3.25h10.5v8H8l-3 3v-3h-2.25v-8Z" stroke="currentColor" stroke-linejoin="round"/><path d="M5.5 6.25h5M5.5 8.75h3" stroke="currentColor" stroke-linecap="round"/>`,
  },
  reload: {
    viewBox: "0 0 16 16",
    body: `<path d="M13.25 8A5.25 5.25 0 1 1 11.54 4.1" stroke="currentColor" stroke-linecap="round"/><path d="M13.5 2.1v3.8h-3.8" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  minus: {
    viewBox: "0 0 16 16",
    body: `<path d="M2.88867 8H13.1109" stroke="currentColor" stroke-linejoin="round"/>`,
  },
  refresh: {
    viewBox: "0 0 16 16",
    body: `<path d="M13.5 8C13.5 11.0376 11.0376 13.5 8 13.5C4.96243 13.5 2.5 11.0376 2.5 8C2.5 4.96243 4.96243 2.5 8 2.5" stroke="currentColor" stroke-linecap="round"/><path d="M8 2.5L6 0.5M8 2.5L10 0.5" stroke="currentColor" stroke-linecap="round"/><path d="M8 2.5V6" stroke="currentColor" stroke-linecap="round"/>`,
  },
  device: {
    viewBox: "0 0 16 16",
    body: `<rect x="3.5" y="1.5" width="9" height="13" rx="1.5" stroke="currentColor"/><path d="M6.5 12.5H9.5" stroke="currentColor" stroke-linecap="round"/>`,
  },
  screenshot: {
    viewBox: "0 0 16 16",
    body: `<path d="M2 4.5C2 3.11929 3.11929 2 4.5 2H11.5C12.8807 2 14 3.11929 14 4.5V11.5C14 12.8807 12.8807 14 11.5 14H4.5C3.11929 14 2 12.8807 2 11.5V4.5Z" stroke="currentColor"/><circle cx="8" cy="8" r="2.5" stroke="currentColor"/>`,
  },
  "workspace-new": {
    viewBox: "0 0 16 16",
    body: `<path d="M2 10.7578V14.0011H5.24324M13.9991 5.24324V2H10.7559M13.9991 10.7578V14.0011H10.7559M2 5.24324V2H5.24324" stroke="currentColor" stroke-miterlimit="10" stroke-linecap="square"/><path d="M8 4.5V11.5M4.5 8H11.5" stroke="currentColor" stroke-linejoin="round"/>`,
  },
  "workspace-isolated": {
    viewBox: "0 0 16 16",
    body: `<path d="M10.5 10.5V5.5H5.5V10.5H10.5Z" fill="currentColor"/><rect x="2.5" y="2.5" width="11" height="11" stroke="currentColor"/>`,
  },
  workspace: {
    viewBox: "0 0 16 16",
    body: `<path d="M2 10.668V14.0013H10.6667M13.9974 10.6667V2H2.66406M13.9974 10.668V14.0013H10.6641M2 10V2H5.33333" stroke="currentColor" stroke-miterlimit="10" stroke-linecap="square"/><path d="M10.6693 10.6654V5.33203H5.33594V10.6654H10.6693Z" fill="currentColor"/>`,
  },
  close: {
    viewBox: "0 0 20 20",
    body: `<path d="M14.4446 5.55566L5.55566 14.4446M5.55566 5.55566L14.4446 14.4446" stroke="currentColor" stroke-linejoin="round"/>`,
  },
  "xmark-small": {
    viewBox: "0 0 16 16",
    body: `<path d="M4.25 11.75L11.75 4.25M11.75 11.75L4.25 4.25" stroke="currentColor"/>`,
  },
  "outline-xmark": {
    viewBox: "0 0 16 16",
    body: `<path fill-rule="evenodd" clip-rule="evenodd" d="M4.99487 5.70186L7.29297 7.99995L4.99487 10.2981L5.70198 11.0052L8.00008 8.70706L10.2982 11.0052L11.0053 10.2981L8.70718 7.99995L11.0053 5.70186L10.2982 4.99475L8.00008 7.29285L5.70198 4.99475L4.99487 5.70186Z" fill="currentColor"/>`,
  },
  "outline-chevron-down": {
    viewBox: "0 0 16 16",
    body: `<path d="M5 6.5L8 9.5L11 6.5" stroke="currentColor"/>`,
  },
  "outline-dots": {
    viewBox: "0 0 16 16",
    body: `<path d="M2.5 7.5H3.5V8.5H2.5V7.5Z" stroke="currentColor"/><path d="M7.5 7.5H8.5V8.5H7.5V7.5Z" stroke="currentColor"/><path d="M12.5 7.5H13.5V8.5H12.5V7.5Z" stroke="currentColor"/>`,
  },
  expand: {
    viewBox: "0 0 16 16",
    body: `<path d="M8.25 6.17773V1.17773M11.25 4.17773L8.25 1.17773L5.25 4.17773" stroke="currentColor"/><path d="M8.25 9.17773V14.1777M11.25 11.1777L8.25 14.1777L5.25 11.1777" stroke="currentColor"/><path d="M4.25 7.67773H12.25" stroke="currentColor"/>`,
  },
  filetree: {
    viewBox: "0 0 16 16",
    body: `<path d="M2.5 1.5V12.2484H6.75M2.5 4.74838H6.75" stroke="currentColor"/><rect x="8.5" y="3.2168" width="6" height="3" fill="none" stroke="currentColor"/><rect x="8.5" y="10.75" width="6" height="3" fill="none" stroke="currentColor"/>`,
  },
  split: {
    viewBox: "0 0 16 16",
    body: `<path d="M1 14H15L15 2H1V14Z" stroke="currentColor"/><rect x="3" y="4" width="4" height="8" fill="currentColor" fill-opacity="0.5"/><rect x="9" y="4" width="4" height="8" fill="currentColor" fill-opacity="0.5"/>`,
  },
  unified: {
    viewBox: "0 0 16 16",
    body: `<path d="M3.00001 4.00045L12.9998 4L13 6.99955L3 7L3.00001 4.00045Z" fill="currentColor" fill-opacity="0.5"/><path d="M3.0001 9H13L12.9999 12H3L3.0001 9Z" fill="currentColor" fill-opacity="0.5"/><path d="M1 14H15L15 2H1V14Z" stroke="currentColor"/>`,
  },
  review: {
    viewBox: "0 0 20 20",
    body: `<rect x="2.25" y="3.25" width="15.5" height="13.5" rx="2.25" stroke="currentColor" stroke-width="1.5"/><path d="M10 3.25V16.75" stroke="currentColor" stroke-width="1.5"/><path d="M5 7H7.5M5 10H7.5M5 13H6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M12.5 7H15M12.5 10H15M13.5 13H15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  },
  "review-active": {
    viewBox: "0 0 20 20",
    body: `<rect x="2.25" y="3.25" width="15.5" height="13.5" rx="2.25" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.5"/><path d="M10 3.25V16.75" stroke="currentColor" stroke-width="1.5"/><path d="M5 7H7.5M5 10H7.5M5 13H6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M12.5 7H15M12.5 10H15M13.5 13H15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  },
  "outline-sliders": {
    viewBox: "0 0 16 16",
    body: `<path d="M11.7779 4.66675H14.4446M11.7779 4.66675C11.7779 5.77132 10.8825 6.66675 9.77789 6.66675C8.67332 6.66675 7.77789 5.77132 7.77789 4.66675M11.7779 4.66675C11.7779 3.56218 10.8825 2.66675 9.77789 2.66675C8.67332 2.66675 7.77789 3.56218 7.77789 4.66675M1.55566 4.66675H7.77789M4.22233 11.3334H1.55566M4.22233 11.3334C4.22233 12.438 5.11776 13.3334 6.22233 13.3334C7.3269 13.3334 8.22233 12.438 8.22233 11.3334M4.22233 11.3334C4.22233 10.2288 5.11776 9.33341 6.22233 9.33341C7.3269 9.33341 8.22233 10.2288 8.22233 11.3334M14.4446 11.3334H8.22233" stroke="currentColor"/>`,
  },
  "outline-copy": {
    viewBox: "0 0 16 16",
    body: `<path d="M4.14908 11.0081H1.76282V1.51758H9.1038V2.55588M14.2225 4.99681H6.75397V14.4873H14.2225V4.99681Z" stroke="currentColor"/>`,
  },
  "outline-square-arrow": {
    viewBox: "0 0 16 16",
    body: `<path d="M13.5555 6.66656V2.44434H9.33326M13.5555 2.44434L7.99993 7.99989M13.5555 9.33324V13.5555C13.5555 13.5555 12.7599 13.5555 11.7777 13.5555H2.44438C2.44438 13.5555 2.44438 12.7599 2.44438 11.7777V4.22213C2.44438 3.2399 2.44434 2.44435 2.44434 2.44435H6.66661" stroke="currentColor"/>`,
  },
  "outline-share": {
    viewBox: "0 0 16 16",
    body: `<path d="M13.5554 10.4445V13.5556C13.5554 13.5556 12.7599 13.5556 11.7777 13.5556H4.22211C3.23989 13.5556 2.44434 13.5556 2.44434 13.5556V10.4445M4.88878 5.55557L7.99989 2.44446L11.111 5.55557M7.99989 2.44446L7.99989 9.11112" stroke="currentColor"/>`,
  },
  reset: {
    viewBox: "0 0 20 20",
    body: `<path d="M5.83333 4.16406L2.5 7.4974L5.83333 10.8307M3.33333 7.4974H17.9167V15.4141H10" stroke="currentColor" stroke-linecap="square"/>`,
  },
  "outline-reset": {
    viewBox: "0 0 20 20",
    body: `<path d="M5.83333 4.16406L2.5 7.4974L5.83333 10.8307M3.33333 7.4974H17.9167V15.4141H10" stroke="currentColor" stroke-linecap="square"/>`,
  },
  archive: {
    viewBox: "0 0 16 16",
    body: `<path d="M13.1112 13.5555V14.0555H13.6112V13.5555H13.1112ZM2.889 13.5555H2.389L2.389 14.0555H2.889V13.5555ZM3.38901 5.55546L3.38901 5.05546L2.38901 5.05546L2.38901 5.55546L2.88901 5.55546L3.38901 5.55546ZM14.4446 2.44434H14.9446V1.94434L14.4446 1.94434L14.4446 2.44434ZM14.4446 5.55545L14.4446 6.05545L14.9446 6.05545V5.55545H14.4446ZM1.55566 5.55546L1.05566 5.55545L1.05566 6.05546L1.55566 6.05546L1.55566 5.55546ZM1.5557 2.44436L1.5557 1.94436L1.05571 1.94436L1.0557 2.44435L1.5557 2.44436ZM13.1112 5.55546H12.6112V13.5555H13.1112H13.6112V5.55546H13.1112ZM2.889 13.5555H3.389L3.38901 5.55546L2.88901 5.55546L2.38901 5.55546L2.389 13.5555H2.889ZM14.4446 2.44434H13.9446V5.55545H14.4446H14.9446V2.44434H14.4446ZM1.55566 5.55546L2.05566 5.55547L2.0557 2.44436L1.5557 2.44436L1.0557 2.44435L1.05566 5.55545L1.55566 5.55546ZM6.22234 8.22213V8.72213H9.7779V8.22213V7.72213H6.22234V8.22213ZM13.1112 13.5555V13.0555H2.889V13.5555V14.0555H13.1112V13.5555ZM1.5557 2.44436L1.5557 2.94436L14.4446 2.94434L14.4446 2.44434L14.4446 1.94434L1.5557 1.94436L1.5557 2.44436ZM14.4446 5.55545L14.4446 5.05545L1.55566 5.05546L1.55566 5.55546L1.55566 6.05546L14.4446 6.05545L14.4446 5.55545Z" fill="currentColor"/>`,
  },
  browser: {
    viewBox: "0 0 16 16",
    body: `<rect x="1.75" y="2.25" width="12.5" height="11.5" rx="2.25" stroke="currentColor"/><path d="M1.75 5.25H14.25" stroke="currentColor"/><path d="M4 3.75H4.5M6.5 3.75H7" stroke="currentColor" stroke-linecap="round"/>`,
  },
  globe: {
    viewBox: "0 0 20 20",
    body: `<circle cx="10" cy="10" r="7.5" stroke="currentColor"/><path d="M2.5 10H17.5M10 2.5C11.6569 4.15685 12.5 6.96061 12.5 10C12.5 13.0394 11.6569 15.8431 10 17.5M10 2.5C8.34315 4.15685 7.5 6.96061 7.5 10C7.5 13.0394 8.34315 15.8431 10 17.5M2.5 10C4.15685 11.6569 6.96061 12.5 10 12.5C13.0394 12.5 15.8431 11.6569 17.5 10M2.5 10C4.15685 8.34315 6.96061 7.5 10 7.5C13.0394 7.5 15.8431 8.34315 17.5 10" stroke="currentColor"/>`,
  },
  mic: {
    viewBox: "0 0 24 24",
    body: `<rect x="8" y="2" width="8" height="12" rx="4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5 11a7 7 0 0 0 14 0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="12" y1="18" x2="12" y2="22" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="9" y1="22" x2="15" y2="22" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  },
  "mic-off": {
    viewBox: "0 0 24 24",
    body: `<rect x="8" y="2" width="8" height="12" rx="4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5 11a7 7 0 0 0 14 0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="12" y1="18" x2="12" y2="22" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="9" y1="22" x2="15" y2="22" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="3" y1="3" x2="21" y2="21" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  },
  speaker: {
    viewBox: "0 0 20 20",
    body: `<path d="M3.2 7.6h2.7l3.4-2.8v10.4L5.9 12.4H3.2V7.6Z" fill="currentColor"/><path d="M12.1 7.2a4.4 4.4 0 0 1 0 5.6M14.6 4.9a7.6 7.6 0 0 1 0 10.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  },
  "speaker-off": {
    viewBox: "0 0 20 20",
    body: `<path d="M3.2 7.6h2.7l3.4-2.8v10.4L5.9 12.4H3.2V7.6Z" fill="currentColor"/><path d="M12.4 8.2l4.4 3.6M16.8 8.2l-4.4 3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  },
  loader: {
    viewBox: "0 0 20 20",
    body: `<path d="M10 2.5V5.5M14.5 5.5L12.5 7.5M17.5 10H14.5M14.5 14.5L12.5 12.5M10 17.5V14.5M5.5 14.5L7.5 12.5M2.5 10H5.5M5.5 5.5L7.5 7.5" stroke="currentColor" stroke-linecap="square"/>`,
  },
  cloud: {
    viewBox: "0 0 20 20",
    body: `<path d="M5.5 14.5C3.29 14.5 1.5 12.71 1.5 10.5C1.5 8.55 2.87 6.91 4.7 6.55C5.18 4.52 7.02 3 9.2 3C11.06 3 12.66 4.13 13.34 5.72C13.62 5.68 13.91 5.66 14.2 5.66C17.1 5.66 19.5 7.82 19.5 10.5C19.5 13.18 17.1 15.5 14.2 15.5H5.5V14.5Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  terminal: {
    viewBox: "0 0 20 20",
    body: `<rect x="2.25" y="3.25" width="15.5" height="13.5" rx="2.25" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 8.25L7.75 10.5L5.5 12.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M10.5 12.75H14.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  },
  upload: {
    viewBox: "0 0 16 16",
    body: `<path d="M8 10.5V2.5M8 2.5L5 5.5M8 2.5L11 5.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 10.5V12.5C2.5 13.0523 2.94772 13.5 3.5 13.5H12.5C13.0523 13.5 13.5 13.0523 13.5 12.5V10.5" stroke="currentColor" stroke-linecap="round"/>`,
  },
  download: {
    viewBox: "0 0 16 16",
    body: `<path d="M8 2.5V10.5M8 10.5L5 7.5M8 10.5L11 7.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 10.5V12.5C2.5 13.0523 2.94772 13.5 3.5 13.5H12.5C13.0523 13.5 13.5 13.0523 13.5 12.5V10.5" stroke="currentColor" stroke-linecap="round"/>`,
  },
  "terminal-active": {
    viewBox: "0 0 20 20",
    body: `<rect x="2.25" y="3.25" width="15.5" height="13.5" rx="2.25" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 8.25L7.75 10.5L5.5 12.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M10.5 12.75H14.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  },
  cut: {
    viewBox: "0 0 16 16",
    body: `<path d="M4.6 2.6 10 10M11.4 2.6 6 10" stroke="currentColor" stroke-linecap="round"/><circle cx="4.2" cy="12.2" r="1.8" stroke="currentColor"/><circle cx="11.8" cy="12.2" r="1.8" stroke="currentColor"/>`,
  },
  inspect: {
    viewBox: "0 0 16 16",
    body: `<circle cx="7" cy="7" r="4.2" stroke="currentColor"/><path d="M10.2 10.2 13.8 13.8" stroke="currentColor" stroke-linecap="round"/><path d="M5.2 7h3.6M7 5.2v3.6" stroke="currentColor" stroke-linecap="round"/>`,
  },
  paste: {
    viewBox: "0 0 16 16",
    body: `<path d="M6 2.6H4.6a1 1 0 0 0-1 1V13a1 1 0 0 0 1 1h6.8a1 1 0 0 0 1-1V3.6a1 1 0 0 0-1-1H10" stroke="currentColor"/><rect x="6" y="1.6" width="4" height="2" rx=".6" stroke="currentColor"/>`,
  },
  print: {
    viewBox: "0 0 16 16",
    body: `<rect x="4.4" y="6.4" width="7.2" height="4.2" rx=".8" stroke="currentColor"/><path d="M5.6 6.4V2.6h4.8v3.8M5.6 10.6v2.8h4.8v-2.8" stroke="currentColor"/>`,
  },
  save: {
    viewBox: "0 0 16 16",
    body: `<path d="M2.6 2.6h9l1.8 1.8V13a.6.6 0 0 1-.6.6H3.2a.6.6 0 0 1-.6-.6V2.6Z" stroke="currentColor"/><path d="M5.6 2.6v3.6h4.8V2.6M5.6 13.6V9.2h4.8v4.4" stroke="currentColor"/>`,
  },
  settings: {
    viewBox: "0 0 16 16",
    body: `<path d="M2.4 4.6h11.2M2.4 8h11.2M2.4 11.4h11.2" stroke="currentColor" stroke-linecap="round"/><circle cx="6" cy="4.6" r="1.4" stroke="currentColor"/><circle cx="10" cy="8" r="1.4" stroke="currentColor"/><circle cx="5.2" cy="11.4" r="1.4" stroke="currentColor"/>`,
  },}

type IconShape = { viewBox: string; body: string }

// The 20x20 glyph set the app already uses; v2 draws its own 16px versions of the same names.
const legacyShapes: Record<string, IconShape> = Object.fromEntries(
  Object.entries(LEGACY_ICONS).map(([name, body]) => [name, { viewBox: "0 0 20 20", body }]),
)

function shape(name: string): IconShape | undefined {
  return (icons as Record<string, IconShape>)[name] ?? legacyShapes[name]
}

const spriteID = "zyraxon-v2-icon-sprite"
const symbol = (name: string) => `zyraxon-v2-icon-${name}`
let spriteInserted = false

function ensureSprite() {
  if (spriteInserted) return
  if (typeof document === "undefined") return
  if (document.getElementById(spriteID)) {
    spriteInserted = true
    return
  }

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.id = spriteID
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("width", "0")
  svg.setAttribute("height", "0")
  svg.style.position = "absolute"
  svg.style.overflow = "hidden"
  svg.innerHTML = Object.entries({ ...legacyShapes, ...icons })
    .map(([name, icon]) => `<symbol id="${symbol(name)}" viewBox="${icon.viewBox}">${icon.body}</symbol>`)
    .join("")
  document.body.insertBefore(svg, document.body.firstChild)
  spriteInserted = true
}

export interface IconProps extends ComponentProps<"svg"> {
  name: keyof typeof icons | (string & {})
  size?: "small" | "normal" | "large"
}

export function Icon(props: IconProps) {
  const [split, rest] = splitProps(props, ["name", "size"])
  const iconName = () => (shape(split.name) ? split.name : "plus")
  const icon = () => shape(iconName()) ?? icons.plus
  const pixelSize = split.size === "small" ? 14 : split.size === "large" ? 20 : 16
  onMount(ensureSprite)

  return (
    <svg
      {...rest}
      data-slot="icon-svg"
      width={pixelSize}
      height={pixelSize}
      viewBox={icon().viewBox}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={rest["aria-hidden"] ?? "true"}
    >
      <use href={`#${symbol(iconName())}`} />
    </svg>
  )
}
