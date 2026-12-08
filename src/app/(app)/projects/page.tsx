'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Kanban,
  Plus,
  Search,
  Filter,
  Calendar,
  MessageSquare,
  ChevronRight,
  ChevronLeft,
  X,
} from 'lucide-react'
import { CreateTaskDialog } from '@/components/tasks/CreateTaskDialog'
import { ProjectsOverview } from '@/components/projects/ProjectsOverview'
import { TaskAssignees } from '@/components/tasks/TaskAssignees'
import { TaskCardSummary } from '@/components/tasks/TaskCardSummary'
import { parseTaskSharedMetadata } from '@/lib/taskMetadata'
import { parseCalendarDate } from '@/lib/calendar'
import { GanttChart, ViewSwitcher, type WorkView } from '@/components/ui/WorkViews'
import { useProjects, useTaskComments } from '@/hooks/useProjects'
import { TaskDetailModal as EnterpriseTaskDetailModal } from '@/components/task-details/TaskDetailModal'
import { useAllProfiles } from '@/hooks/useProfiles'
import { useProfile } from '@/hooks/useProfile'
import type { ProjectTask, TaskPriority } from '@/types/database'

const PRIORITY_CONFIG: Record<
  TaskPriority,
  { label: string; bg: string; text: string; border: string }
> = {
  urgent: { label: 'Urgent', bg: '#FEE2E2', text: '#DC2626', border: '#FCA5A5' },
  high: { label: 'High', bg: '#FFEDD5', text: '#EA580C', border: '#FDBA74' },
  medium: { label: 'Medium', bg: '#E0F2FE', text: '#0284C7', border: '#7DD3FC' },
  low: { label: 'Low', bg: '#F3F4F6', text: '#4B5563', border: '#E5E7EB' }
}

export default function ProjectsPage() {
  return (
    <Suspense
      fallback={(
        <div className="flex h-full flex-1 items-center justify-center bg-[var(--surface-subtle)] text-sm text-[var(--muted-foreground)]">
          Loading project board...
        </div>
      )}
    >
      <ProjectsPageContent />
    </Suspense>
  )
}

function ProjectsPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryString = searchParams.toString()
  const urlBoardId = searchParams.get('board')
  const urlTaskId = searchParams.get('task')
  const newTaskRequested = searchParams.get('newTask') === '1'
  const showOverview = !urlBoardId && !urlTaskId && !newTaskRequested
  const {
    boards,
    activeBoardId,
    columns,
    tasks,
    workspaceTasks,
    workspaceColumns,
    isLoading,
    isCatalogLoading,
    catalogError,
    boardError,
    refetchProjects,
    createBoard,
    createColumn,
    createTask,
    moveTask,
    moveTaskToBoard,
    updateTask,
    deleteTask,
    addTaskComment
  } = useProjects(urlBoardId || undefined)

  const { data: teamProfiles = [] } = useAllProfiles()
  const { data: currentProfile } = useProfile()

  // State for Modals
  const [showNewBoardModal, setShowNewBoardModal] = useState(false)
  const [newBoardName, setNewBoardName] = useState('')
  const [newBoardDesc, setNewBoardDesc] = useState('')

  const [showNewColumnModal, setShowNewColumnModal] = useState(false)
  const [newColName, setNewColName] = useState('')

  const [showNewTaskModal, setShowNewTaskModal] = useState(false)
  const [targetColumnId, setTargetColumnId] = useState<string>('')

  const [selectedTask, setSelectedTask] = useState<ProjectTask | null>(null)
  const { data: existingTaskComments = [] } = useTaskComments(selectedTask?.id)
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null)
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [priorityFilter, setPriorityFilter] = useState<string>('all')
  const [workView, setWorkView] = useState<WorkView>('board')

  useEffect(() => {
    if (!newTaskRequested || !activeBoardId || !columns[0]) return
    const params = new URLSearchParams(queryString)
    setTargetColumnId(columns[0].id)
    setShowNewTaskModal(true)
    params.set('board', activeBoardId)
    params.delete('newTask')
    const next = params.toString()
    router.replace(next ? `/projects?${next}` : '/projects', { scroll: false })
  }, [activeBoardId, columns, newTaskRequested, queryString, router])

  // Filter tasks by search & priority
  const filteredTasks = useMemo(() => {
    const needle = searchQuery.toLowerCase()
    return tasks.filter((t) => {
      const matchesSearch = t.title.toLowerCase().includes(needle) || t.description?.toLowerCase().includes(needle)
      return matchesSearch && (priorityFilter === 'all' || t.priority === priorityFilter)
    })
  }, [tasks, searchQuery, priorityFilter])
  const columnNames = useMemo(() => new Map(columns.map((column) => [column.id, column.name])), [columns])
  const tasksByColumn = useMemo(() => {
    const grouped = new Map<string, ProjectTask[]>()
    for (const task of filteredTasks) {
      const group = grouped.get(task.column_id)
      if (group) group.push(task)
      else grouped.set(task.column_id, [task])
    }
    return grouped
  }, [filteredTasks])

  const handleBoardChange = (boardId: string) => {
    setSelectedTask(null)
    setSearchQuery('')
    setPriorityFilter('all')
    const params = new URLSearchParams(queryString)
    if (boardId) params.set('board', boardId)
    else params.delete('board')
    params.delete('task')
    params.delete('newTask')
    const next = params.toString()
    router.push(next ? `/projects?${next}` : '/projects', { scroll: false })
  }

  // Handlers
  const handleCreateBoard = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newBoardName.trim()) return
    const board = await createBoard({ name: newBoardName.trim(), description: newBoardDesc.trim() })
    handleBoardChange(board.id)
    setNewBoardName('')
    setNewBoardDesc('')
    setShowNewBoardModal(false)
  }

  const handleCreateColumn = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newColName.trim() || !activeBoardId) return
    await createColumn({ boardId: activeBoardId, name: newColName.trim() })
    setNewColName('')
    setShowNewColumnModal(false)
  }

  const handleDuplicateTask = async (source: ProjectTask, newTaskId?: string) => {
    return createTask({
      id: newTaskId,
      boardId: source.board_id,
      columnId: source.column_id,
      title: `${source.title} (copy)`,
      description: source.description || undefined,
      priority: source.priority,
      assigneeId: source.assignee_id || undefined,
      assigneeIds: source.assignee_ids,
      labels: source.labels,
      taskMetadata: parseTaskSharedMetadata(source.task_metadata),
      dueDate: source.due_date || undefined,
      startDate:source.start_date||undefined,
      estimatedHours:source.estimated_hours??undefined,
    })
  }

  const currentBoard = boards.find((b) => b.id === activeBoardId)

  useEffect(() => {
    if (!urlTaskId) {
      setSelectedTask(null)
      return
    }

    setSelectedTask(tasks.find((item) => item.id === urlTaskId) ?? null)
  }, [tasks, urlTaskId])

  const openTask = (task: ProjectTask) => {
    setSelectedTask(task)
    const params = new URLSearchParams(queryString)
    params.set('board', task.board_id)
    params.set('task', task.id)
    router.push(`/projects?${params.toString()}`, { scroll: false })
  }

  const handleCloseTask = () => {
    setSelectedTask(null)
    const params = new URLSearchParams(queryString)
    params.delete('task')
    const query = params.toString()
    router.replace(query ? `/projects?${query}` : '/projects', { scroll: false })
  }

  const handleDrop = async (columnId: string) => {
    if (!draggedTaskId) return
    const position = tasks.filter((task) => task.column_id === columnId).length
    await moveTask({ taskId: draggedTaskId, targetColumnId: columnId, newPosition: position })
    setDraggedTaskId(null)
    setDragOverColumnId(null)
  }

  return (
    <div className="min-h-0 min-w-0 flex-1 flex flex-col h-full bg-[var(--app-bg)] overflow-hidden">
      {/* Top Header */}
      {!showOverview && <header className="bg-[var(--surface)] border-b border-[var(--ui-border)] px-4 sm:px-6 py-3 sm:py-4 flex flex-wrap items-center justify-between gap-3 sm:gap-4 flex-shrink-0 z-10 shadow-2xs">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <button type="button" onClick={() => handleBoardChange('')} className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-[var(--link)] hover:bg-[var(--surface-muted)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"><ChevronLeft size={15} />All projects</button>
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-black flex items-center justify-center text-white shadow-sm flex-shrink-0">
            <Kanban size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Select project"
                value={activeBoardId || ''}
                onChange={(e) => handleBoardChange(e.target.value)}
                className="text-base sm:text-lg font-bold text-[var(--foreground)] bg-transparent focus:outline-none cursor-pointer border border-transparent hover:border-[var(--ui-border)] rounded-lg px-1 sm:px-2 py-0.5 transition-colors max-w-[145px] sm:max-w-[240px] truncate"
              >
                {boards.length === 0 && <option value="">No Project Boards</option>}
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-[var(--muted-foreground)] hidden sm:block">
              {currentBoard?.description || 'Track team tasks and project progress'}
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
          {/* Search bar */}
          <div className="relative flex-1 sm:flex-none">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
            <input
              type="text"
              placeholder="Search tasks..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-[var(--surface-muted)] border border-[var(--ui-border)] rounded-lg w-full sm:w-48 focus:outline-none focus:border-[#000000] focus:bg-[var(--surface)] transition-all"
            />
          </div>

          {/* Priority filter */}
          <div className="flex items-center gap-1.5 bg-[var(--surface-muted)] border border-[var(--ui-border)] rounded-lg px-2.5 py-1 text-xs text-[var(--foreground)]">
            <Filter size={13} className="text-[var(--muted-foreground)]" />
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="bg-transparent focus:outline-none cursor-pointer font-medium"
            >
              <option value="all">All Priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>

          <ViewSwitcher value={workView} onChange={setWorkView} includeBoard />

          {/* New Board Button */}
          <button
            type="button"
            onClick={() => setShowNewBoardModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--foreground)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] border border-[var(--ui-border)] rounded-lg transition-colors cursor-pointer"
          >
            <Plus size={14} /> New Board
          </button>

          {/* New Task Button */}
          {activeBoardId && columns.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setTargetColumnId(columns[0]?.id || '')
                setShowNewTaskModal(true)
              }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-black hover:bg-[#18181B] rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Plus size={14} /> Add Task
            </button>
          )}
        </div>
      </header>}

      {/* Main Board View */}
      <main className={`min-h-0 min-w-0 flex-1 p-4 sm:p-6 ${showOverview ? 'overflow-y-auto' : 'overflow-x-auto overflow-y-hidden'}`}>
        {(showOverview ? catalogError : boardError) ? (
          <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 text-sm text-[var(--muted-foreground)]"><p>Unable to load your projects. Please try again.</p><button type="button" onClick={() => void refetchProjects()} className="rounded-lg bg-[var(--primary)] px-4 py-2 font-semibold text-white">Try again</button></div>
        ) : (showOverview ? isCatalogLoading : isLoading) ? (
          <div className="h-full flex items-center justify-center text-[var(--muted-foreground)] text-sm gap-2">
            <div className="w-5 h-5 border-2 border-[#1E40AF] border-t-transparent rounded-full animate-spin" />
            {showOverview ? 'Loading projects...' : 'Loading project board...'}
          </div>
        ) : showOverview ? (
          <ProjectsOverview boards={boards} tasks={workspaceTasks} columns={workspaceColumns} onOpenBoard={handleBoardChange} onCreateBoard={() => setShowNewBoardModal(true)} />
        ) : boards.length > 0 && !currentBoard ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center"><h1 className="text-lg font-semibold">Project unavailable</h1><p className="text-sm text-[var(--muted-foreground)]">This project may have been archived, or you may no longer have access.</p><button type="button" onClick={() => handleBoardChange('')} className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white">View all projects</button></div>
        ) : boards.length === 0 ? (
          /* Empty state */
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto px-4">
            <div className="w-16 h-16 rounded-2xl bg-[var(--primary-soft)] flex items-center justify-center text-[var(--link)] mb-4">
              <Kanban size={32} />
            </div>
            <h3 className="text-lg font-bold text-[var(--foreground)] mb-1">No Project Boards Yet</h3>
            <p className="text-sm text-[var(--muted-foreground)] mb-6">
              Create your first project board to track tasks, assign team members, and monitor progress.
            </p>
            <button
              type="button"
              onClick={() => setShowNewBoardModal(true)}
              className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-xl shadow-md transition-all cursor-pointer"
            >
              <Plus size={16} /> Create First Board
            </button>
          </div>
        ) : workView === 'list' ? (
          <div className="h-full overflow-y-auto rounded-xl border border-[var(--ui-border)] bg-[var(--surface)]">
            <div className="grid min-w-[720px] grid-cols-[minmax(260px,1fr)_150px_110px_150px_90px] border-b border-[var(--ui-border)] bg-[var(--surface-raised)] px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-[var(--muted-foreground)]"><span>Task</span><span>Status</span><span>Priority</span><span>Assignee</span><span>Due</span></div>
            {filteredTasks.map((task) => <button key={task.id} type="button" onClick={() => openTask(task)} className="grid w-full min-w-[720px] grid-cols-[minmax(260px,1fr)_150px_110px_150px_90px] items-center border-b border-[var(--ui-border)] px-4 py-3 text-left last:border-b-0 hover:bg-[var(--surface-muted)]"><span className="min-w-0"><strong className="block truncate text-xs">{task.title}</strong><span className="block truncate text-[10px] text-[var(--muted-foreground)]">{task.description || 'No description'}</span><TaskCardSummary task={task} className="mt-1" /></span><span className="text-xs text-[var(--muted-foreground)]">{columnNames.get(task.column_id) || 'Unknown'}</span><span><span className="rounded-full px-2 py-1 text-[10px] font-bold" style={{ background: PRIORITY_CONFIG[task.priority].bg, color: PRIORITY_CONFIG[task.priority].text }}>{PRIORITY_CONFIG[task.priority].label}</span></span><span className="flex items-center gap-2 text-xs"><TaskAssignees task={task} profiles={teamProfiles} showNames /></span><span className="text-xs text-[var(--muted-foreground)]">{task.due_date ? parseCalendarDate(task.due_date)?.toLocaleDateString(undefined,{month:'short',day:'numeric'}) : '—'}</span></button>)}
            {!filteredTasks.length && <div className="grid min-h-48 place-items-center text-sm text-[var(--muted-foreground)]">No tasks match your filters.</div>}
          </div>
        ) : workView === 'gantt' ? (
          <GanttChart items={filteredTasks.map((task) => ({ id: task.id, title: task.title, subtitle: columnNames.get(task.column_id), start: task.start_date || task.created_at, end: task.due_date || task.start_date || task.created_at, color: PRIORITY_CONFIG[task.priority].text, onClick: () => openTask(task) }))} emptyText="Add tasks to see the project timeline." />
        ) : (
          /* Kanban Board Columns */
          <div className="h-full flex items-start gap-4 sm:gap-5 pb-4">
            {columns.map((col) => {
              const colTasks = tasksByColumn.get(col.id) ?? []

              return (
                <div
                  key={col.id}
                  onDragOver={(event) => { event.preventDefault(); setDragOverColumnId(col.id) }}
                  onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragOverColumnId(null) }}
                  onDrop={(event) => { event.preventDefault(); void handleDrop(col.id) }}
                  className={`w-72 sm:w-80 flex-shrink-0 flex flex-col max-h-full rounded-2xl border shadow-xs transition-all ${dragOverColumnId === col.id ? 'bg-[var(--primary-soft)] border-[#289ED8] ring-2 ring-[#289ED8]/15' : 'bg-[var(--surface-subtle)] border-[var(--ui-border)]'}`}
                >
                  {/* Column Header */}
                  <div className="p-3.5 flex items-center justify-between border-b border-[var(--ui-border)] bg-white/60 rounded-t-2xl">
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-bold text-[var(--foreground)]">{col.name}</h4>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--secondary-foreground)]">
                        {colTasks.length}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setTargetColumnId(col.id)
                        setShowNewTaskModal(true)
                      }}
                      className="p-1 rounded-lg text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--surface)]/80 transition-colors"
                      title="Add task to column"
                    >
                      <Plus size={16} />
                    </button>
                  </div>

                  {/* Task Cards Container */}
                  <div className="flex-1 p-3 overflow-y-auto space-y-3">
                    {colTasks.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[var(--muted-foreground)] border-2 border-dashed border-[var(--control-border)] rounded-xl">
                        No tasks here
                      </div>
                    ) : (
                      colTasks.map((task) => {
                        const prio = PRIORITY_CONFIG[task.priority] || PRIORITY_CONFIG.medium

                        return (
                          <div
                            key={task.id}
                            draggable
                            onDragStart={(event) => { setDraggedTaskId(task.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', task.id) }}
                            onDragEnd={() => { setDraggedTaskId(null); setDragOverColumnId(null) }}
                            onClick={() => openTask(task)}
                            className={`group bg-[var(--surface)] p-4 rounded-xl border border-[var(--ui-border)] shadow-xs hover:shadow-md hover:border-[#A9D5E9] transition-all cursor-grab active:cursor-grabbing relative ${draggedTaskId === task.id ? 'opacity-45 scale-[.98]' : ''}`}
                          >
                            {/* Priority Badge & Card Header */}
                            <div className="flex items-center justify-between mb-2">
                              <span
                                className="text-[10px] font-bold px-2 py-0.5 rounded-md border"
                                style={{
                                  backgroundColor: prio.bg,
                                  color: prio.text,
                                  borderColor: prio.border
                                }}
                              >
                                {prio.label}
                              </span>

                              {/* Column move controls */}
                              <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                                {columns.findIndex((c) => c.id === col.id) > 0 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      const prevCol = columns[columns.findIndex((c) => c.id === col.id) - 1]
                                      moveTask({ taskId: task.id, targetColumnId: prevCol.id, newPosition: 0 })
                                    }}
                                    className="p-1 rounded text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                                    title="Move Left"
                                  >
                                    <ChevronLeft size={14} />
                                  </button>
                                )}
                                {columns.findIndex((c) => c.id === col.id) < columns.length - 1 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      const nextCol = columns[columns.findIndex((c) => c.id === col.id) + 1]
                                      moveTask({ taskId: task.id, targetColumnId: nextCol.id, newPosition: 0 })
                                    }}
                                    className="p-1 rounded text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                                    title="Move Right"
                                  >
                                    <ChevronRight size={14} />
                                  </button>
                                )}
                              </div>
                            </div>

                            <TaskCardSummary task={task} className="mb-2" />
                            {/* Task Title */}
                            <h5 className="text-xs font-bold text-[var(--foreground)] mb-1 line-clamp-2">
                              {task.title}
                            </h5>

                            {/* Task Description Preview */}
                            {task.description && (
                              <p className="text-[11px] text-[var(--muted-foreground)] mb-3 line-clamp-2 leading-relaxed">
                                {task.description}
                              </p>
                            )}

                            {/* Card Footer: Metadata */}
                            <div className="flex items-center justify-between pt-2 border-t border-[var(--ui-border)] text-[11px] text-[var(--muted-foreground)]">
                              <div className="flex items-center gap-2">
                                {task.due_date && (
                                  <span className="flex items-center gap-1 text-[var(--secondary-foreground)] font-medium">
                                    <Calendar size={12} className="text-[var(--muted-foreground)]" />
                                    {parseCalendarDate(task.due_date)?.toLocaleDateString(undefined, {
                                      month: 'short',
                                      day: 'numeric'
                                    })}
                                  </span>
                                )}

                                {(task.comments_count || 0) > 0 && (
                                  <span className="flex items-center gap-1">
                                    <MessageSquare size={12} className="text-[var(--muted-foreground)]" />
                                    {task.comments_count}
                                  </span>
                                )}
                              </div>

                              <TaskAssignees task={task} profiles={teamProfiles} size={22} />
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )
            })}

            {/* Add Column Button */}
            <button
              type="button"
              onClick={() => setShowNewColumnModal(true)}
              className="w-72 flex-shrink-0 p-4 rounded-2xl border-2 border-dashed border-[var(--control-border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:border-[#94A3B8] flex items-center justify-center gap-2 text-sm font-semibold transition-colors bg-white/40 cursor-pointer"
            >
              <Plus size={18} /> Add Column
            </button>
          </div>
        )}
      </main>

      {/* MODAL: New Board */}
      {showNewBoardModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--surface)] rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[var(--ui-border)]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-[var(--foreground)]">Create New Project Board</h3>
              <button
                onClick={() => setShowNewBoardModal(false)}
                className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateBoard} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--secondary-foreground)] mb-1">Board Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Mobile App Redesign"
                  value={newBoardName}
                  onChange={(e) => setNewBoardName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[var(--ui-border)] rounded-lg focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--secondary-foreground)] mb-1">Description</label>
                <textarea
                  placeholder="Brief overview of this board's goals..."
                  rows={3}
                  value={newBoardDesc}
                  onChange={(e) => setNewBoardDesc(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[var(--ui-border)] rounded-lg focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewBoardModal(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[var(--secondary-foreground)] hover:bg-[var(--surface-muted)] rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg shadow-xs"
                >
                  Create Board
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: New Column */}
      {showNewColumnModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-[var(--surface)] rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-[var(--ui-border)]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-[var(--foreground)]">Add Column</h3>
              <button
                onClick={() => setShowNewColumnModal(false)}
                className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateColumn} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--secondary-foreground)] mb-1">Column Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. QA Testing"
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[var(--ui-border)] rounded-lg focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewColumnModal(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[var(--secondary-foreground)] hover:bg-[var(--surface-muted)] rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg shadow-xs"
                >
                  Add Column
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CreateTaskDialog
        open={showNewTaskModal}
        onOpenChange={setShowNewTaskModal}
        boards={boards}
        columns={workspaceColumns.length ? workspaceColumns : columns}
        profiles={Array.from(new Map([...(currentProfile ? [currentProfile] : []), ...teamProfiles].map(profile => [profile.id, profile])).values())}
        meId={currentProfile?.id}
        defaultBoardId={activeBoardId}
        defaultColumnId={targetColumnId}
        availableLabels={Array.from(new Set(workspaceTasks.flatMap(task => task.labels ?? [])))}
        onCreate={async (input) => {
          const task = await createTask(input)
          if (task.board_id !== activeBoardId) handleBoardChange(task.board_id)
          return task
        }}
      />

      {/* MODAL: Task Detail & Comments */}
      {selectedTask && (
        <EnterpriseTaskDetailModal
          key={selectedTask.id}
          task={selectedTask}
          columns={columns}
          boards={boards}
          availableTasks={workspaceTasks.length ? workspaceTasks : tasks}
          availableColumns={workspaceColumns.length ? workspaceColumns : columns}
          teamProfiles={Array.from(new Map([...(currentProfile ? [currentProfile] : []), ...teamProfiles].map((profile) => [profile.id, profile])).values())}
          currentProfile={currentProfile || undefined}
          initialComments={existingTaskComments}
          onClose={handleCloseTask}
          onUpdate={updateTask}
          onDelete={deleteTask}
          onDuplicate={handleDuplicateTask}
          onMove={moveTaskToBoard}
          onAddComment={addTaskComment}
        />
      )}
    </div>
  )
}
