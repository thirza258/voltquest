import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { useI18n } from '../../i18n/index.jsx'
import { threedModel } from '../../engine/pcb/manufacturing.js'

/** Lazy 3D assembly preview. Illustrative geometry, not a STEP model or an enclosure-fit guarantee. */
export default function Pcb3DView({ project, netlist }) {
  const { t } = useI18n()
  const mount = useRef(null)
  const [exploded, setExploded] = useState(false)
  const [failed, setFailed] = useState(false)
  const model = useRef(threedModel(project, netlist))
  const rebuild = useRef(null)
  model.current = threedModel(project, netlist)

  useEffect(() => {
    const host = mount.current
    if (!host) return undefined
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    } catch {
      setFailed(true)
      return undefined
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(host.clientWidth, host.clientHeight)
    host.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#0f172a')
    const camera = new THREE.PerspectiveCamera(45, host.clientWidth / Math.max(1, host.clientHeight), 0.1, 5000)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.target.set(0, 0, 0)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.4))
    const key = new THREE.DirectionalLight(0xffffff, 2)
    key.position.set(60, 100, 50)
    scene.add(key)
    const group = new THREE.Group()
    scene.add(group)
    const componentGroup = new THREE.Group()
    group.add(componentGroup)
    const scale = 1000

    function build() {
      while (group.children.length > 1) { const child = group.children.at(-1); group.remove(child); child.traverse?.((node) => { node.geometry?.dispose?.(); node.material?.dispose?.() }) }
      group.add(componentGroup)
      while (componentGroup.children.length) { const child = componentGroup.children[0]; componentGroup.remove(child); child.traverse?.((node) => { node.geometry?.dispose?.(); node.material?.dispose?.() }) }
      const data = model.current
      const width = data.board.widthM * scale, depth = data.board.heightM * scale, thickness = data.board.thicknessM * scale
      const board = new THREE.Mesh(new THREE.BoxGeometry(width, thickness, depth), new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.55, metalness: 0.15 }))
      board.position.set(0, 0, 0)
      group.add(board)
      const traceMaterialTop = new THREE.LineBasicMaterial({ color: '#f59e0b' })
      const traceMaterialBottom = new THREE.LineBasicMaterial({ color: '#60a5fa' })
      for (const trace of project.layout.traces) {
        // Layout y grows downward; the model maps it to -z after centring.
        const geometry = new THREE.BufferGeometry().setFromPoints(trace.points.map((point) => new THREE.Vector3(point.x * scale - width / 2, thickness / 2 + 0.08, depth / 2 - point.y * scale)))
        group.add(new THREE.Line(geometry, trace.layer === 'bottom' ? traceMaterialBottom : traceMaterialTop))
      }
      for (const pad of data.pads) {
        const padMesh = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(pad.wM * scale / 2, 0.25), Math.max(pad.wM * scale / 2, 0.25), 0.18, 16), new THREE.MeshStandardMaterial({ color: pad.side === 'bottom' ? '#93c5fd' : '#fbbf24', metalness: 0.75, roughness: 0.3 }))
        padMesh.position.set(pad.xM * scale - width / 2, thickness / 2 + 0.1, depth / 2 - pad.yM * scale)
        group.add(padMesh)
      }
      for (const via of project.layout.vias) {
        const hole = new THREE.Mesh(new THREE.CylinderGeometry(via.drillM * scale / 2, via.drillM * scale / 2, thickness + 0.4, 12), new THREE.MeshStandardMaterial({ color: '#f8fafc' }))
        hole.position.set(via.x * scale - width / 2, 0, depth / 2 - via.y * scale)
        group.add(hole)
      }
      for (const component of data.components) {
        const body = new THREE.Mesh(new THREE.BoxGeometry(Math.max(component.widthM * scale, 0.8), Math.max(component.componentHeightM * scale, 0.4), Math.max(component.heightM * scale, 0.8)), new THREE.MeshStandardMaterial({ color: component.layer === 'bottom' ? '#c7d2fe' : '#e2e8f0', roughness: 0.6, metalness: 0.1 }))
        body.position.set(component.xM * scale - width / 2, thickness / 2 + Math.max(component.componentHeightM * scale, 0.4) / 2 + (exploded ? 18 : 0.02), depth / 2 - component.yM * scale)
        body.userData = { reference: component.reference, heightM: component.componentHeightM }
        componentGroup.add(body)
        if (component.reference) {
          const canvas = document.createElement('canvas')
          canvas.width = 256; canvas.height = 64
          const context = canvas.getContext('2d')
          context.fillStyle = '#0f172a'; context.font = 'bold 28px sans-serif'; context.textAlign = 'center'
          context.fillText(component.reference, 128, 40)
          const texture = new THREE.CanvasTexture(canvas)
          const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }))
          label.position.copy(body.position).add(new THREE.Vector3(0, Math.max(component.componentHeightM * scale, 0.4) / 2 + 3, 0))
          label.scale.set(10, 2.5, 1)
          componentGroup.add(label)
        }
      }
      const span = Math.max(width, depth)
      camera.position.set(span * 0.9, span * 0.75, span * 0.9)
      controls.target.set(0, 0, 0)
      controls.update()
    }
    rebuild.current = build
    build()
    let frame
    const animate = () => { controls.update(); renderer.render(scene, camera); frame = requestAnimationFrame(animate) }
    animate()
    const resize = () => { if (!host.clientWidth || !host.clientHeight) return; renderer.setSize(host.clientWidth, host.clientHeight); camera.aspect = host.clientWidth / host.clientHeight; camera.updateProjectionMatrix() }
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    observer?.observe(host)
    window.addEventListener('resize', resize)
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
      controls.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      scene.traverse((node) => { node.geometry?.dispose?.(); node.material?.dispose?.() })
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { rebuild.current?.() }, [exploded, project, netlist])

  if (failed) return <p role="alert" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t('WebGL is unavailable, so the 3D view cannot open. The 2D layout, DRC and manufacturing exports still work.')}</p>
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2"><button type="button" className="rounded border border-line bg-white px-3 py-1.5 text-xs font-medium" onClick={() => setExploded((value) => !value)}>{t(exploded ? 'Assembled view' : 'Exploded view')}</button><span className="text-xs text-slate-600">{t('Drag to orbit · wheel to zoom · right-drag to pan')}</span></div>
    <div ref={mount} className="h-[440px] w-full overflow-hidden rounded-lg border border-line" role="img" aria-label={t('3D PCB assembly preview')} />
    <p className="text-xs text-slate-600">{t('Illustrative board, component and connector geometry for mechanical orientation. It is not a STEP model, thermal model or enclosure-fit guarantee.')}</p>
  </div>
}
