export const studentCountStages = [
    {
        $lookup: {
            from: 'users',
            localField: '_id',
            foreignField: 'classesTaken',
            as: 'users',
        },
    },
    { $addFields: { userCount: { $size: '$users' } } },
    { $project: { users: 0 } },
] as const
