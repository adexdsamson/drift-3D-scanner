/** The API that the web app was built for. */
const API = 'http://localhost:5080'
/** Where the web app keeps the key of this guest. */
const GUEST = 'drift.guest'
/** The scan has to load and be drawn, without a graphics card in CI. */
const OPENING = { timeout: 60_000 }
/** The list asks for news every 10 s. */
const NEWS = { timeout: 15_000 }

const CRACK = 'Crack in the roof bolt plate'
const WATER = 'Water on the floor'

/** Opens the page as one person: with their saved key, or as someone who was never here. */
function openAs(guest: string | null, url = '/') {
  cy.visit(url, {
    onBeforeLoad({ localStorage, sessionStorage }) {
      localStorage.clear()
      sessionStorage.clear()
      if (guest) localStorage.setItem(GUEST, guest)
    },
  })
  cy.get('aside[aria-label="Comments"]', OPENING)
}

const row = (number: number, options?: { timeout: number }) =>
  cy.get(`article[aria-label^="Comment ${number} by "]`, options)

const scan = () => cy.get('[role="application"][aria-label^="3D scan"]')
const draft = () => cy.get('textarea[placeholder="What should the team check here?"]')

/** What the browser has saved for the guest who is on the page. */
const savedGuest = () =>
  cy
    .window()
    .its('localStorage')
    .invoke('getItem', GUEST)
    .should('be.a', 'string')
    .then((saved) => String(saved))

/** Enter picks the spot in the middle of the view. Waits for a pin, which shows once the scan is drawn. */
function pickSpot() {
  cy.get('button[aria-label^="Comment "][aria-pressed]:visible', OPENING)
  scan().focus()
  scan().then(([view]) => {
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    view.dispatchEvent(enter)
    // Or a check that nothing opened would prove nothing.
    expect(enter.defaultPrevented, 'the scan used the key').to.equal(true)
  })
}

/** Makes a link in the open room. It is not the link in `other`, which shows before it. */
function inviteLink(role: 'Reviewer' | 'Viewer', other = '') {
  cy.contains('button', /^Invite$/).click()
  cy.get(`[role="dialog"] [role="radio"][value="${role}"]`).click()
  cy.get('input[aria-label="Invite link"]').should(($link) => {
    expect($link.val()).to.include('?invite=').and.not.equal(other)
  })
  return cy
    .get('input[aria-label="Invite link"]')
    .invoke('val')
    .then((link) => {
      cy.get('[role="dialog"]').contains('button', 'Close').click()
      cy.get('[role="dialog"]').should('not.exist')
      return cy.wrap(String(link), { log: false })
    })
}

/** Posts straight to the API with this guest's token, past the web app. */
function postDirectly(guest: string, text: string) {
  const { guestKey } = JSON.parse(guest) as { guestKey: string }
  return cy
    .request<{ token: string }>('POST', `${API}/api/sessions`, { guestKey })
    .then(({ body }) =>
      cy.request({
        method: 'POST',
        url: `${API}/api/comments`,
        headers: { Authorization: `Bearer ${body.token}` },
        body: { text, point: [0, 0, 0], camera: { position: [1, 1, 1], target: [0, 0, 0] } },
        failOnStatusCode: false,
      }),
    )
}

// One test, because each step needs the room of the step before. One browser plays all three
// people in turn. The API allows 60 requests a minute from one address, and this stays under it.
describe('Shared review', () => {
  it('lets a reviewer comment, a lead resolve and a viewer only look', () => {
    cy.log('**Lead: start a room and invite two people**')
    openAs(null)
    cy.contains('button', 'Start a room').click()
    row(1)
    savedGuest().then((lead) => {
      inviteLink('Reviewer').then((reviewerLink) => {
        inviteLink('Viewer', reviewerLink).then((viewerLink) => {
          cy.log('**Reviewer: join and add a comment**')
          openAs(null, reviewerLink)
          cy.location('search').should('equal', '')
          scan().should('have.attr', 'aria-label').and('include', 'Enter pins a comment')
          pickSpot()
          draft().type(CRACK)
          cy.contains('button', 'Post comment').click()
          row(4).should('contain.text', CRACK)
          row(1).contains('button', /^Resolve$/).should('not.exist')

          savedGuest().then((reviewer) => {
            cy.log('**Lead: see it, and see the next one without a reload**')
            openAs(lead)
            row(4, NEWS).should('contain.text', CRACK)
            postDirectly(reviewer, WATER).its('status').should('equal', 200)
            row(5, NEWS).should('contain.text', WATER)
          })

          cy.log('**Lead: resolve it**')
          row(4).contains('button', /^Resolve$/).click()
          row(4).contains('span', /^Resolved$/)

          cy.log('**Viewer: see it, with no way to add one**')
          openAs(null, viewerLink)
          row(4, NEWS).should('contain.text', CRACK).contains('span', /^Resolved$/)
          cy.contains('To add one, ask the lead for a reviewer link.')
          scan().should('have.attr', 'aria-label').and('not.include', 'Enter pins a comment')
          pickSpot()
          cy.wait(1000) // "not.exist" is true at once, so give a draft the time to open
          draft().should('not.exist')
          cy.contains('button', /^(Reply|Resolve|Reopen|Edit|Delete|Invite|Post comment)$/).should(
            'not.exist',
          )

          cy.log('**Viewer: refused by the API too**')
          savedGuest()
            .then((viewer) => postDirectly(viewer, 'Not allowed'))
            .its('status')
            .should('equal', 403)
        })
      })
    })
  })
})
