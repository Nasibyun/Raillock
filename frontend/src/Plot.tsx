import { useEffect, useRef } from 'react'
import { init, use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
use([LineChart, GridComponent, TooltipComponent, LegendComponent, SVGRenderer])
export default function Plot({ data }: { data: { t: number; completed: number; accepted: number }[] }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!host.current) return
    const chart = init(host.current, undefined, { renderer: 'svg' })
    const styles = getComputedStyle(host.current)
    const color = (token: string) => styles.getPropertyValue(token).trim()
    const draw = () => chart.setOption({
      animation: false,
      color: [color('--aqua'), color('--red')],
      legend: { top: 0, bottom: 'auto', textStyle: { color: color('--muted') } },
      tooltip: { trigger: 'axis', backgroundColor: color('--card'), textStyle: { color: color('--ink') } },
      grid: { top: 36, left: 60, right: 18, bottom: 36 },
      xAxis: { type: 'value', axisLabel: { formatter: '{value}s', color: color('--muted') } },
      yAxis: {
        type: 'value',
        axisLabel: { color: color('--muted') },
        splitLine: { lineStyle: { color: color('--line') } },
      },
      series: ['Completed', 'Confirmed'].map((name, i) => ({
        name,
        type: 'line',
        data: data.map((v) => [Number(v.t.toFixed(3)), i ? v.accepted : v.completed]),
      })),
    })
    draw()
    const theme = new MutationObserver(draw)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(host.current)
    return () => {
      theme.disconnect()
      observer.disconnect()
      chart.dispose()
    }
  }, [data])
  return <div ref={host} style={{ height: 215 }} />
}
