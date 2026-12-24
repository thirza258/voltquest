// @vitest-environment jsdom
// @vitest-environment-options { "url": "http://localhost:5173" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { LocaleProvider } from '../../i18n/index.jsx'
import { installMemoryStorage } from '../../test-utils/localStorage.js'
import { pageCount, readSearchParams, searchRequest } from './searchModel.js'
import { navSectionFor } from '../workspace/AppHeader.jsx'

const client = vi.hoisted(() => ({ api: { search: { query: vi.fn(), suggest: vi.fn() } } }))
vi.mock('../../api/client.js', async importOriginal => ({ ...(await importOriginal()), api: client.api }))

const { default: SearchPage } = await import('./SearchPage.jsx')

const result = (overrides = {}) => ({ type: 'course', id: 'net-addressing', title: '2. IPv4 addressing and subnetting', summary: 'Plan addresses.',
  url: '/networking/net-addressing', category: { id: 'networking', label: 'Networking' }, difficulty: 'Fundamental', date: null, ...overrides })
const response = (overrides = {}) => ({ query: 'subnet', terms: ['subnet'], total: 2, offset: 0, limit: 20,
  results: [result({ type: 'topic', id: 'subnetting', title: 'Subnetting', url: '/paths/network-engineer#competency-subnetting', category: { id: 'network-engineer', label: 'Network Engineer' } }), result()],
  facets: { types: [{ id: 'course', label: 'Courses', count: 1 }, { id: 'topic', label: 'Competencies', count: 1 }],
    difficulties: [{ id: 'Fundamental', label: 'Fundamental', count: 2 }], categories: [{ id: 'networking', label: 'Networking', count: 1 }] },
  recommendations: [], ...overrides })

let location
function Spy() { location = useLocation(); return null }
function renderAt(route) {
  return render(<LocaleProvider><MemoryRouter initialEntries={[route]}><Routes><Route path="/search" element={<><SearchPage /><Spy /></>} /></Routes></MemoryRouter></LocaleProvider>)
}
const lastRequest = () => client.api.search.query.mock.calls.at(-1)[0]

beforeEach(() => {
  installMemoryStorage()
  client.api.search.query.mockReset().mockResolvedValue(response())
  client.api.search.suggest.mockReset().mockResolvedValue({ suggestions: [] })
})
afterEach(cleanup)

describe('search address', () => {
  it('reads only known values and pages within the API window', () => {
    const state = readSearchParams(new URLSearchParams('q=pwm&type=course&type=nope&type=course&difficulty=Hard&sort=recent&page=99'))
    expect(state).toEqual({ q: 'pwm', types: ['course'], difficulty: '', category: '', sort: 'recent', page: 25 })
    expect(searchRequest(state).offset).toBe(480)
    expect(pageCount(1234)).toBe(25)
    expect(pageCount(21)).toBe(2)
  })

  it('is a section of the mobile header menu', () => {
    expect(navSectionFor('/search')).toBe('search')
  })
})

describe('/search', () => {
  it('searches from the address and links every result to its page', async () => {
    renderAt('/search?q=subnet')
    const results = await screen.findByRole('region', { name: 'Search results' })
    expect(within(results).getByRole('link', { name: 'Subnetting' }).getAttribute('href')).toBe('/paths/network-engineer#competency-subnetting')
    expect(within(results).getByRole('link', { name: '2. IPv4 addressing and subnetting' }).getAttribute('href')).toBe('/networking/net-addressing')
    expect(within(results).getByText('2 results')).toBeTruthy()
    expect(lastRequest()).toEqual({ q: 'subnet', type: [], difficulty: '', category: '', sort: 'relevance', limit: 20, offset: 0 })
  })

  it('updates the address after typing, and filters by type, difficulty and sort', async () => {
    renderAt('/search?q=subnet&page=2')
    await screen.findByText('2 results')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'routing' } })
    await waitFor(() => expect(lastRequest()).toMatchObject({ q: 'routing', offset: 0 }), { timeout: 2000 })
    expect(location.search).toBe('?q=routing')

    fireEvent.click(await screen.findByRole('button', { name: /Courses/ }))
    await waitFor(() => expect(lastRequest().type).toEqual(['course']))
    fireEvent.change(screen.getByLabelText('Difficulty'), { target: { value: 'Advanced' } })
    await waitFor(() => expect(lastRequest()).toMatchObject({ difficulty: 'Advanced', type: ['course'] }))
    fireEvent.change(screen.getByLabelText('Difficulty'), { target: { value: 'Expert' } })
    await waitFor(() => expect(lastRequest()).toMatchObject({ difficulty: 'Expert', type: ['course'] }))
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'recent' } })
    await waitFor(() => expect(lastRequest().sort).toBe('recent'))
    expect(new URLSearchParams(location.search).getAll('type')).toEqual(['course'])
  })

  it('keeps a shared page and filters after the typing pause', async () => {
    client.api.search.query.mockResolvedValue(response({ total: 45 }))
    renderAt('/search?q=subnet&type=course&page=2')
    await screen.findByText('Page 2 of 3')
    await new Promise(resolve => setTimeout(resolve, 500))
    expect(new URLSearchParams(location.search).get('page')).toBe('2')
    expect(new URLSearchParams(location.search).getAll('type')).toEqual(['course'])
    expect(lastRequest()).toMatchObject({ q: 'subnet', type: ['course'], offset: 20 })
    expect(client.api.search.query).toHaveBeenCalledTimes(1)
  })

  it('pages through results', async () => {
    client.api.search.query.mockResolvedValue(response({ total: 45 }))
    renderAt('/search?q=c')
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }))
    await waitFor(() => expect(lastRequest().offset).toBe(20))
    expect(screen.getByText('Page 2 of 3')).toBeTruthy()
  })

  it('offers content suggestions as plain links while typing', async () => {
    client.api.search.suggest.mockResolvedValue({ suggestions: [{ type: 'topic', title: 'Subnetting', url: '/paths/network-engineer#competency-subnetting' }] })
    renderAt('/search')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'subn' } })
    const nav = await screen.findByRole('navigation', { name: 'Suggestions' })
    expect(within(nav).getByRole('link', { name: 'Subnetting' }).getAttribute('href')).toBe('/paths/network-engineer#competency-subnetting')
    expect(client.api.search.suggest).toHaveBeenCalledWith('subn', expect.anything())
  })

  it('recommends learning paths when nothing matches', async () => {
    client.api.search.query.mockResolvedValue(response({ total: 0, results: [], facets: { types: [], difficulties: [], categories: [] },
      recommendations: [result({ type: 'path', id: 'network-engineer', title: 'Network Engineer', url: '/paths/network-engineer' })] }))
    renderAt('/search?q=zzz')
    expect(await screen.findByText('No results for “zzz”.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Network Engineer' }).getAttribute('href')).toBe('/paths/network-engineer')
  })

  it('explains a rate limit and retries', async () => {
    client.api.search.query.mockRejectedValueOnce(Object.assign(new Error('search_rate_limited'), { status: 429 }))
    renderAt('/search?q=x')
    expect((await screen.findByRole('alert')).textContent).toMatch(/Too many searches/)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('2 results')).toBeTruthy()
  })
})
