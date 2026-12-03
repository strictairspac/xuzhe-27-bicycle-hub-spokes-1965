<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { occupiedStock, openShortages, remainingStock, requiredAllocations, shelfStock } from '../core/inventory'
import { useWorkspace, workspace } from '../store'
import type { Handoff } from '../core/types'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const resignTarget = ref('')
const resignNote = ref('')
const resignError = ref('')
// 请求凭证：同一张表单发起的重复点击/网络重试共用一个号，成功后换新号，保证不重复占料
const signToken = ref(crypto.randomUUID())
const resignToken = ref(crypto.randomUUID())

const runs = computed(() => app.state.runs)
const run = computed(() => runs.value.find(row => row.id === selected.value) ?? runs.value[0])
const active = computed<Handoff | undefined>(() =>
  run.value ? app.state.handoffs.find(item => item.status === 'active' && item.runId === run.value.id) : undefined)
const history = computed(() => run.value ? app.state.handoffs.filter(item => item.runId === run.value.id && item.status === 'superseded') : [])

const required = computed(() => run.value ? requiredAllocations(run.value) : [])
const shortages = computed(() => run.value ? openShortages(run.value) : [])
const stockRows = computed(() => {
  const shelf = shelfStock(app.state.items)
  const used = occupiedStock(app.state.handoffs)
  const rest = remainingStock(app.state.items, app.state.handoffs)
  return [...shelf.keys()].sort((a, b) => a - b).map(length => ({
    length,
    shelf: shelf.get(length) ?? 0,
    occupied: used.get(length) ?? 0,
    rest: rest.get(length) ?? 0,
  }))
})
const otherRuns = computed(() => runs.value.filter(row => row.id !== run.value?.id))
const targetRun = computed(() => otherRuns.value.find(row => row.id === resignTarget.value) ?? otherRuns.value[0])
const targetShortages = computed(() => targetRun.value ? openShortages(targetRun.value) : [])
const targetRequired = computed(() => targetRun.value ? requiredAllocations(targetRun.value) : [])
const isReviewer = computed(() => app.state.role === 'reviewer')

function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
}
function submitSign() {
  if (!run.value) return
  const result = workspace.sign(run.value.id, note.value, signToken.value)
  error.value = result.error
  if (result.ok) {
    note.value = ''
    signToken.value = crypto.randomUUID()
  }
}
function submitResign() {
  if (!active.value || !targetRun.value) return
  const targetId = targetRun.value.id
  const result = workspace.resign(active.value.id, targetId, resignNote.value, resignToken.value)
  resignError.value = result.error
  if (result.ok) {
    resignNote.value = ''
    resignTarget.value = ''
    resignToken.value = crypto.randomUUID()
    // 切到新生效单对应的演算，避免页面停在已留档的旧单上
    selected.value = targetId
  }
}
function exportChain() {
  if (run.value) exportHandoff(run.value, app.state.handoffs)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="试算不占料；仅在签发或改签成功时按选定规格实际占用剩余现货，缺料只报规格不换料。" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong>
            <small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入 ·
              <StatusPill :tone="app.state.handoffs.some(h => h.status === 'active' && h.runId === row.id) ? 'good' : 'neutral'">
                {{ app.state.handoffs.some(h => h.status === 'active' && h.runId === row.id) ? '生效中' : '未签发' }}
              </StatusPill>
            </small>
          </button>
        </div></section>

        <section class="panel">
          <h2>料架现货与占用</h2>
          <table class="stock-table">
            <thead><tr><th>规格</th><th>在架</th><th>已占</th><th>剩余</th></tr></thead>
            <tbody>
              <tr v-for="row in stockRows" :key="row.length" :class="{ tight: row.rest === 0 }">
                <td>{{ row.length }} mm</td><td>{{ row.shelf }} 根</td><td>{{ row.occupied }} 根</td><td>{{ row.rest }} 根</td>
              </tr>
            </tbody>
          </table>
          <p class="hint">后续试算与签发均按“剩余 = 在架 − 生效交接单占用”配料。</p>
        </section>

        <section class="panel">
          <div class="actions"><h2>交接凭证</h2>
            <StatusPill :tone="active ? 'good' : 'neutral'">{{ active ? '已签发·生效中' : '待签发' }}</StatusPill>
          </div>

          <template v-if="!active">
            <h3>本单拟占料</h3>
            <ul v-if="required.length" class="alloc-list">
              <li v-for="item in required" :key="item.length">{{ item.length }} mm × {{ item.count }} 根</li>
            </ul>
            <ul v-if="shortages.length" class="feedback-list">
              <li v-for="line in shortages" :key="line">{{ line }}</li>
            </ul>
            <label class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="!isReviewer" /></label>
            <div class="actions action-row">
              <AppButton primary :disabled="!isReviewer || shortages.length > 0" @click="submitSign">{{ meta.handoff }}</AppButton>
            </div>
            <p v-if="error" class="feedback" role="alert">{{ error }}</p>
            <p v-if="!isReviewer" class="hint">请切换到复核员签发。</p>
            <p v-else-if="shortages.length" class="hint">两侧未凑齐，不能签发；请按上面缺料规格补料后重开试算，本页不会替换规格。</p>
          </template>

          <template v-else>
            <p class="signed-note">{{ active.note }}<br /><small>{{ rowTime(active.at) }} · 凭证号 {{ active.id.slice(0, 8) }}</small></p>
            <h3>本单已占料（改签时可沿用）</h3>
            <ul class="alloc-list">
              <li v-for="item in active.allocations" :key="item.length">{{ item.length }} mm × {{ item.count }} 根</li>
            </ul>
            <div class="actions action-row"><AppButton :disabled="app.state.role === 'reader'" @click="exportChain">导出凭证</AppButton></div>

            <h3>改签为另一份演算</h3>
            <label class="field"><span>目标演算</span>
              <select v-model="resignTarget" :disabled="!isReviewer">
                <option value="" disabled>选择目标演算</option>
                <option v-for="row in otherRuns" :key="row.id" :value="row.id">{{ row.scenario }} · {{ rowTime(row.at) }}</option>
              </select>
            </label>
            <template v-if="targetRun">
              <p class="hint">目标拟占料：
                <span v-if="targetRequired.length"><span v-for="item in targetRequired" :key="item.length">{{ item.length }} mm × {{ item.count }} 根；</span></span>
                <span v-else>无可用配料</span>
              </p>
              <ul v-if="targetShortages.length" class="feedback-list">
                <li v-for="line in targetShortages" :key="line">{{ line }}</li>
              </ul>
            </template>
            <label class="field"><span>改签说明</span><textarea v-model="resignNote" rows="3" :disabled="!isReviewer" /></label>
            <div class="actions action-row">
              <AppButton primary :disabled="!isReviewer || !targetRun || targetShortages.length > 0" @click="submitResign">改签换单</AppButton>
            </div>
            <p v-if="resignError" class="feedback" role="alert">{{ resignError }}</p>
            <p class="hint">两侧都凑齐才换单；失败时旧单与已占料照旧，原凭证保留可查。</p>
          </template>
        </section>

        <section v-if="history.length" class="panel">
          <h2>历史凭证（改签留档）</h2>
          <div v-for="item in history" :key="item.id" class="history-card">
            <div class="actions"><strong>凭证号 {{ item.id.slice(0, 8) }}</strong><StatusPill tone="neutral">已改签</StatusPill></div>
            <p class="signed-note">{{ item.note }}<br /><small>签发 {{ rowTime(item.at) }} · 改签于 {{ item.replacedAt ? rowTime(item.replacedAt) : '—' }}</small></p>
            <ul class="alloc-list"><li v-for="allocation in item.allocations" :key="allocation.length">{{ allocation.length }} mm × {{ allocation.count }} 根</li></ul>
          </div>
        </section>
      </div>
      <ResultPanel :result="run.result" />
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
