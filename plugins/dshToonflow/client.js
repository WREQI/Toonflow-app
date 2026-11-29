/**
 * dsh-toonflow —— 客户端那一半。
 *
 * 三件事：
 *   ① 注册一个右侧栏 tab 类型（kind: `toonflow`），引导页给一张卡片；
 *   ② 正文是一个 iframe，指向本插件的同源反向代理（或直连上游）；
 *   ③ 设置页加一张「Toonflow」卡片，改地址/开关代理/重新探测。
 *
 * 格式：`__ModuleLoader__` 懒 CJS（与 DSH 内置客户端插件产物一致），
 * **不需要构建步骤**，改完这个文件重启或热替换即可。零依赖，只用 `react`。
 *
 * 数据全部走本插件已有的宿主路由，不新增接口：
 *   GET    /dsh-toonflow/config.json   → 生效配置 + 前缀
 *   POST   /dsh-toonflow/config.json   → 写 upstream / label / initialPath / proxy
 *   DELETE /dsh-toonflow/config.json   → 恢复默认
 *   GET    /dsh-toonflow/probe         → 探测上游
 *   *      /dsh-toonflow/upstream/*    → 反向代理
 */
window.__ModuleLoader__.load({
  id: 'dsh-toonflow',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')
    var h = React.createElement

    // 排查标记：页面里 `window.__DSH_TOONFLOW_CLIENT__` 应为 'v1'。
    window.__DSH_TOONFLOW_CLIENT__ = 'v1'

    var KIND = 'toonflow'
    var ID = 'dsh-toonflow'
    var CONFIG_URL = '/dsh-toonflow/config.json'
    var PROBE_URL = '/dsh-toonflow/probe'

    /** 语义色 token，亮/暗主题自动适配。 */
    var C = {
      label: 'var(--dsw-alias-label-primary)',
      dim: 'var(--dsw-alias-label-secondary)',
      border: 'var(--dsw-alias-border-l1)',
      borderStrong: 'var(--dsw-alias-border-l2)',
      layer: 'var(--dsw-alias-bg-layer-1)',
      brand: 'var(--dsw-alias-brand-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      ok: 'var(--dsw-alias-state-success-primary)',
    }

    var S = {
      card: {
        border: '1px solid ' + C.border,
        borderRadius: '12px',
        background: C.layer,
        padding: '14px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      },
      title: { fontSize: '13px', fontWeight: 600, color: C.label },
      row: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      name: { fontSize: '12.5px', color: C.label, flex: '0 0 auto', minWidth: '72px' },
      note: { fontSize: '11.5px', color: C.dim, flex: '1 1 100%', lineHeight: 1.6, overflowWrap: 'anywhere' },
      input: {
        flex: '1 1 200px',
        minWidth: 0,
        fontSize: '12.5px',
        padding: '5px 9px',
        borderRadius: '7px',
        border: '1px solid ' + C.borderStrong,
        background: 'transparent',
        color: C.label,
        fontFamily: 'inherit',
      },
      button: {
        fontSize: '12px',
        padding: '5px 11px',
        borderRadius: '7px',
        border: '1px solid ' + C.borderStrong,
        background: 'transparent',
        color: C.label,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      buttonOn: {
        fontSize: '12px',
        padding: '5px 11px',
        borderRadius: '7px',
        border: '1px solid ' + C.brand,
        background: 'color-mix(in srgb, ' + C.brand + ' 18%, transparent)',
        color: C.label,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      frame: { width: '100%', height: '100%', border: '0', display: 'block', background: '#0b0b0c' },
      frameWrap: { width: '100%', height: '100%', position: 'relative', display: 'flex', flexDirection: 'column', minHeight: 0 },
      overlay: {
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '10px',
        padding: '24px',
        textAlign: 'center',
        background: C.layer,
        color: C.label,
        fontSize: '12.5px',
        lineHeight: 1.7,
      },
    }

    /** 读 JSON；失败回 null，界面自己显示错误。 */
    function readJson(url, init) {
      return fetch(url, init || { cache: 'no-store' })
        .then(function (response) {
          return response.ok ? response.json() : null
        })
        .catch(function () {
          return null
        })
    }

    /** 把配置拼成真正的 iframe 地址。 */
    function embedUrl(config) {
      if (config === null || config === undefined) return null
      var path = typeof config.initialPath === 'string' && config.initialPath !== '' ? config.initialPath : '/'
      if (config.proxy === true) {
        var prefix = typeof config.prefix === 'string' && config.prefix !== '' ? config.prefix : '/dsh-toonflow/upstream'
        return prefix + (path.charAt(0) === '/' ? path : '/' + path)
      }
      var base = typeof config.upstream === 'string' ? config.upstream.replace(/\/+$/, '') : ''
      if (base === '') return null
      return base + (path.charAt(0) === '/' ? path : '/' + path)
    }

    /**
     * tab 正文。
     *
     * 拿到框架注入的 `useTabInfo`（读 `tab.navigation.params`）与 `useStore`。
     * 这里不需要 store：一个 tab 一个 iframe，刷新用 `tab.actions.bindCommands`
     * 把刷新命令接到 iframe 的 reload 上，让 DSH 的刷新快捷键也能用。
     */
    function ToonflowBody(props) {
      var useTabInfo = props.useTabInfo
      var tabInfo = useTabInfo()
      var tab = tabInfo.tab

      var configState = React.useState(null)
      var config = configState[0]
      var setConfig = configState[1]
      var errorState = React.useState('')
      var error = errorState[0]
      var setError = errorState[1]
      var reloadState = React.useState(0)
      var reloadKey = reloadState[0]
      var setReloadKey = reloadState[1]
      var frameRef = React.useRef(null)

      React.useEffect(function () {
        var cancelled = false
        readJson(CONFIG_URL).then(function (payload) {
          if (cancelled) return
          if (payload === null) {
            setError('读不到插件配置（宿主路由没应答）。')
            return
          }
          setError('')
          setConfig(payload)
        })
        return function () {
          cancelled = true
        }
      }, [])

      // 让本 tab 的刷新命令接到 iframe：DSH 的刷新快捷键/菜单会用到。
      React.useEffect(
        function () {
          if (tab === undefined || tab.actions === undefined) return
          return tab.actions.bindCommands({
            refresh: function () {
              var node = frameRef.current
              if (node !== null && typeof node.contentWindow !== 'undefined') {
                try {
                  // 同源（代理模式）才能这样刷；跨源就退回重设 src。
                  node.contentWindow.location.reload()
                  return
                } catch (err) {
                  /* 跨源，走下面的重设 src */
                }
              }
              setReloadKey(function (value) {
                return value + 1
              })
            },
          })
        },
        [tab === undefined ? null : tab.actions, tab === undefined ? null : tab.id],
      )

      var url = embedUrl(config)
      // 导航参数可以覆盖初始路径（比如从别处 openTab 时带 params.path）。
      var params = tab === undefined || tab.navigation === undefined ? undefined : tab.navigation.params
      if (params !== undefined && params !== null && typeof params.path === 'string' && config !== null) {
        var overridePath = params.path.charAt(0) === '/' ? params.path : '/' + params.path
        url = embedUrl(Object.assign({}, config, { initialPath: overridePath }))
      }

      if (config === null) {
        return h(
          'div',
          { style: S.frameWrap },
          h('div', { style: S.overlay }, error === '' ? '正在读取 Toonflow 配置…' : error),
        )
      }

      if (url === null) {
        return h(
          'div',
          { style: S.frameWrap },
          h(
            'div',
            { style: S.overlay },
            h('div', null, '还没有可用的 Toonflow 地址。'),
            h('div', { style: { color: C.dim } }, '打开 设置 → Toonflow，填 upstream（默认 http://127.0.0.1:3000）。'),
          ),
        )
      }

      return h(
        'div',
        { style: S.frameWrap },
        h('iframe', {
          key: url + '#' + reloadKey,
          ref: frameRef,
          src: url,
          style: S.frame,
          title: (config.label || 'Toonflow') + ' 画布',
          allow: 'clipboard-read; clipboard-write; fullscreen; autoplay',
          allowFullScreen: true,
        }),
      )
    }

    /**
     * 设置页卡片：地址、代理开关、探测、恢复默认。
     */
    function SettingsPage() {
      var configState = React.useState(null)
      var config = configState[0]
      var setConfig = configState[1]
      var draftState = React.useState('')
      var draft = draftState[0]
      var setDraft = draftState[1]
      var statusState = React.useState('')
      var status = statusState[0]
      var setStatus = statusState[1]
      var toneState = React.useState('')
      var tone = toneState[0]
      var setTone = toneState[1]
      var busyState = React.useState(false)
      var busy = busyState[0]
      var setBusy = busyState[1]

      var load = React.useCallback(function () {
        return readJson(CONFIG_URL).then(function (payload) {
          if (payload === null) {
            setStatus('读不到插件配置（宿主路由没应答）。')
            setTone('warn')
            return
          }
          setConfig(payload)
          setDraft(payload.upstream || '')
        })
      }, [])

      React.useEffect(function () {
        load()
      }, [load])

      var save = React.useCallback(
        function (patch) {
          setBusy(true)
          setStatus('保存中…')
          setTone('')
          return readJson(CONFIG_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          })
            .then(function (payload) {
              setBusy(false)
              if (payload === null || payload.ok !== true) {
                setStatus((payload && payload.error) || '保存失败。')
                setTone('warn')
                return
              }
              setConfig(payload)
              setDraft(payload.upstream || '')
              setStatus('已保存到 ' + (payload.wrote || payload.configFile || '配置文件'))
              setTone('ok')
            })
            .catch(function (error) {
              setBusy(false)
              setStatus('保存失败：' + String(error))
              setTone('warn')
            })
        },
        [],
      )

      var doProbe = React.useCallback(function () {
        setBusy(true)
        setStatus('探测中…')
        setTone('')
        readJson(PROBE_URL)
          .then(function (payload) {
            setBusy(false)
            if (payload === null || payload.probe === undefined) {
              setStatus('探测没有拿到结果。')
              setTone('warn')
              return
            }
            var p = payload.probe
            if (p.ok === true) {
              setStatus('可达：HTTP ' + p.status + ' · ' + p.ms + 'ms → ' + p.upstream)
              setTone('ok')
            } else {
              setStatus('不可达：' + (p.detail || 'unknown') + ' · ' + p.ms + 'ms → ' + p.upstream)
              setTone('warn')
            }
          })
          .catch(function (error) {
            setBusy(false)
            setStatus('探测失败：' + String(error))
            setTone('warn')
          })
      }, [])

      var restore = React.useCallback(function () {
        setBusy(true)
        setStatus('恢复默认中…')
        readJson(CONFIG_URL, { method: 'DELETE' })
          .then(function (payload) {
            setBusy(false)
            if (payload === null || payload.ok !== true) {
              setStatus((payload && payload.error) || '恢复默认失败。')
              setTone('warn')
              return
            }
            setConfig(payload)
            setDraft(payload.upstream || '')
            setStatus('已恢复默认（用户配置文件已删除）。')
            setTone('ok')
          })
          .catch(function (error) {
            setBusy(false)
            setStatus('恢复默认失败：' + String(error))
            setTone('warn')
          })
      }, [])

      if (config === null) {
        return h('div', { style: S.card }, h('div', { style: S.title }, 'Toonflow'), h('div', { style: S.note }, '正在加载…'))
      }

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { style: S.card },
          h('div', { style: S.title }, 'Toonflow 服务'),
          h(
            'div',
            { style: S.row },
            h('span', { style: S.name }, '地址'),
            h('input', {
              style: S.input,
              value: draft,
              placeholder: 'http://127.0.0.1:3000',
              spellCheck: false,
              onChange: function (event) {
                setDraft(event.target.value)
              },
              onKeyDown: function (event) {
                if (event.key === 'Enter') save({ upstream: draft })
              },
            }),
            h(
              'button',
              {
                style: busy ? S.button : S.button,
                disabled: busy,
                onClick: function () {
                  save({ upstream: draft })
                },
              },
              '保存',
            ),
            h(
              'button',
              {
                style: S.button,
                disabled: busy,
                onClick: doProbe,
              },
              '重新探测',
            ),
          ),
          h(
            'div',
            { style: S.row },
            h('span', { style: S.name }, '同源代理'),
            h(
              'button',
              {
                style: config.proxy === true ? S.buttonOn : S.button,
                disabled: busy,
                onClick: function () {
                  save({ proxy: config.proxy !== true })
                },
              },
              config.proxy === true ? '已开启 · 点此关闭' : '已关闭 · 点此开启',
            ),
            h('span', { style: { fontSize: '11px', color: C.dim } }, '推荐开启：绕过 X-Frame-Options / CSP'),
          ),
          h(
            'div',
            { style: S.row },
            h('span', { style: S.name }, '打开路径'),
            h('input', {
              style: S.input,
              value: config.initialPath || '/',
              spellCheck: false,
              onChange: function (event) {
                save({ initialPath: event.target.value })
              },
            }),
            h(
              'button',
              { style: S.button, disabled: busy, onClick: restore },
              '恢复默认',
            ),
          ),
          status === ''
            ? null
            : h(
                'div',
                {
                  style: {
                    fontSize: '11.5px',
                    lineHeight: 1.6,
                    color: tone === 'warn' ? C.warn : tone === 'ok' ? C.ok : C.dim,
                    overflowWrap: 'anywhere',
                  },
                },
                status,
              ),
          h(
            'div',
            { style: S.note },
            '侧栏嵌入地址：' +
              (config.proxy === true ? config.prefix || '/dsh-toonflow/upstream' : config.upstream) +
              (config.initialPath || '/'),
          ),
        ),
        h(
          'div',
          { style: S.card },
          h('div', { style: S.title }, '配置文件'),
          h('div', { style: S.note }, config.configFile || '(默认值，没有用户配置文件)'),
          h(
            'div',
            { style: S.note },
            '来源：' + ((config.sources || []).length === 0 ? '内置默认值' : (config.sources || []).join(' → ')),
          ),
          (config.warnings || []).length === 0
            ? null
            : h('div', { style: { ...S.note, color: C.warn } }, (config.warnings || []).join(' / ')),
        ),
      )
    }

    /**
     * 注册。
     *
     * 顺序很重要：先声明 tab 类型（静态面），再注册正文与标题（keyed slot）。
     * 两处都放在 `ctx.effect` 里，与插件同生共死。
     */
    function apply(ctx) {
      window.__DSH_TOONFLOW_APPLY__ = true

      // ① tab 类型：一个页类型，不需要 patterns（按 kind 打开）。
      ctx.effect(function () {
        return ctx.sidebarRightTabs.register({
          id: ID,
          kind: KIND,
          priority: 'extension',
          title: function () {
            return 'Toonflow'
          },
          guide: [
            {
              id: 'open',
              order: 60,
              title: function () {
                return 'Toonflow'
              },
              description: function () {
                return 'AI 短剧 / 漫剧画布，直接在这里打开'
              },
            },
          ],
        })
      }, 'dsh-toonflow.type')

      // ② 正文：按定义 id 派发。
      ctx.effect(function () {
        return ctx.slots.inject('sidebar.right.pane.tab', function () {
          return ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab',
              key: ID,
            },
            ToonflowBody,
          )
        })
      }, 'dsh-toonflow.body')

      // ③ 标题：实时读配置里的 label，改了立刻生效。
      ctx.effect(function () {
        return ctx.slots.inject('sidebar.right.pane.tab.title', function () {
          return ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab.title',
              key: ID,
            },
            function ToonflowTitle() {
              var state = React.useState(null)
              var label = state[0]
              var setLabel = state[1]
              React.useEffect(function () {
                var cancelled = false
                readJson(CONFIG_URL).then(function (payload) {
                  if (cancelled || payload === null) return
                  setLabel(payload.label || 'Toonflow')
                })
                return function () {
                  cancelled = true
                }
              }, [])
              return h('span', null, label || 'Toonflow')
            },
          )
        })
      }, 'dsh-toonflow.title')

      // ④ 设置卡片。
      ctx.effect(function () {
        return ctx.slots.inject('settings.section', function () {
          return ctx.slots.register(
            {
              name: 'settings.section',
              id: 'dsh-toonflow',
              order: 41,
              label: function () {
                return 'Toonflow'
              },
            },
            SettingsPage,
          )
        })
      }, 'dsh-toonflow.settings')
    }

    exports.apply = apply
    exports.inject = ['slots', 'sidebarRightTabs']
    return module.exports
  },
})
