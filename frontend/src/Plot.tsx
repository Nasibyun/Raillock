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
    chart.setOption({
      animation: false,
      color: ['#416eeb', '#16a382'],
      legend: { top: 0, bottom: 'auto', textStyle: { color: '#8594ab' } },
      tooltip: { trigger: 'axis' },
      grid: { top: 36, left: 60, right: 18, bottom: 36 },
      xAxis: { type: 'value', axisLabel: { formatter: '{value}s', color: '#8594ab' } },
      yAxis: {
        type: 'value',
        axisLabel: { color: '#8594ab' },
        splitLine: { lineStyle: { color: '#91a2ba33' } },
      },
      series: ['Completed', 'Confirmed'].map((name, i) => ({
        name,
        type: 'line',
        data: data.map((v) => [Number(v.t.toFixed(3)), i ? v.accepted : v.completed]),
      })),
    })
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(host.current)
    return () => {
      observer.disconnect()
      chart.dispose()
    }
  }, [data])
  return <div ref={host} style={{ height: 215 }} />
}
