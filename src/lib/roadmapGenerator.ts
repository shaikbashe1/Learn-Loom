import { auth, db, storage } from '@/db/firebase';
import { collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { staticRoadmaps } from '@/data/roadmaps';
import { v4 as uuidv4 } from 'uuid';

export async function generateAndSaveRoadmap(
  userId: string,
  domain: string,
  targetRole: string,
  difficulty: 'beginner' | 'intermediate' | 'advanced'
) {
  let token = '';
  try {
    if (auth.currentUser) {
      token = await auth.currentUser.getIdToken();
    }
  } catch (error) {
    console.error('Failed to get auth token', error);
  }

  // 1. Fetch template
  let template;
  try {
    const res = await fetch('/api/ai-roadmap', {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ domain, role: targetRole, difficulty })
    });
    if (res.ok) {
      template = await res.json();
    } else {
      console.warn("AI generation failed, falling back to static roadmap.");
      template = staticRoadmaps[domain] || staticRoadmaps['web-development'];
    }
  } catch (err) {
    console.warn("Failed to fetch AI roadmap, falling back to static roadmap.", err);
    template = staticRoadmaps[domain] || staticRoadmaps['web-development'];
  }
  
  const roadmapId = uuidv4();
  
  let multiplier = 1;
  if (difficulty === 'intermediate') multiplier = 0.8;
  if (difficulty === 'advanced') multiplier = 0.5;

  const totalWeeks = template.estimated_weeks ? Math.max(4, Math.round(template.estimated_weeks * multiplier)) : 12;

  // 2. Insert Roadmap
  try {
    await setDoc(doc(db, 'user_roadmaps', roadmapId), {
      id: roadmapId,
      user_id: userId,
      title: `${difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} ${template.title}`,
      description: template.description,
      domain: domain,
      target_role: targetRole,
      difficulty: difficulty,
      estimated_weeks: totalWeeks,
      progress_percentage: 0,
      created_at: new Date().toISOString()
    });
  } catch (rError) {
    throw rError;
  }

  // 3. Prepare Stages & Items
  for (let i = 0; i < template.phases.length; i++) {
    const phase = template.phases[i];
    const stageId = uuidv4();

    await setDoc(doc(db, 'roadmap_stages', stageId), {
      id: stageId,
      roadmap_id: roadmapId,
      title: phase.title,
      description: `Mastering ${phase.topics.slice(0, 3).join(', ')}...`,
      phase_number: phase.phase,
      status: i === 0 ? 'in_progress' : 'locked',
      xp_reward: phase.duration_weeks * 50,
      order_index: i
    });

    const items: any[] = [];
    
    // Convert topics into items
    (phase.topics || []).forEach((topic: string, idx: number) => {
      items.push({
        id: uuidv4(),
        stage_id: stageId,
        title: `Learn ${topic}`,
        item_type: 'course',
        resource_url: null,
        status: 'pending',
        duration_minutes: 60,
        order_index: items.length
      });
    });

    // Convert assignments
    (phase.assignments || []).forEach((asg: string, idx: number) => {
      items.push({
        id: uuidv4(),
        stage_id: stageId,
        title: `Assignment: ${asg}`,
        item_type: 'project',
        resource_url: null,
        status: 'pending',
        duration_minutes: 120,
        order_index: items.length
      });
    });

    if (items.length > 0) {
      for (const item of items) {
        await setDoc(doc(db, 'roadmap_items', item.id), item);
      }
    }
  }

  return roadmapId;
}
